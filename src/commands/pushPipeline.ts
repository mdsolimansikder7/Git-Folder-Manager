import * as vscode from 'vscode';
import { askCommitMessage, rememberMessage } from '../dialogs/commitDialog';
import { confirmPush } from '../dialogs/pushConfirmation';
import { resolveTarget } from '../dialogs/repositoryDialog';
import { commitPaths } from '../git/gitCommit';
import { getAheadCount, isValidBranchName } from '../git/gitService';
import { pushToGitHub } from '../git/gitPush';
import { getChanges } from '../git/gitStatus';
import { pathsOf, stageChanges } from '../git/gitStaging';
import { branchExists } from '../github/branchService';
import { GitHubApiError } from '../github/githubApi';
import { getToken } from '../github/githubAuth';
import { confirmSensitive } from '../security/sensitiveFileCheck';
import { ensureGitHubAccess, validatePushAccess } from '../security/permissionManager';
import { getSettings } from '../settings/configuration';
import { CancelledError, GfmError, redact, reportError } from '../utils/errorHandler';
import { runWithProgress } from '../utils/progress';
import { Target } from '../utils/workspaceUtils';
import { resolveSelection } from './selection';

/**
 * The safe workflow shared by every push command:
 * identify items → find repo → verify auth → verify repo/branch access → commit dialog →
 * stage ONLY the selected changes → commit → push → notify.
 * Git pushes commits, not folders, so the selected paths are staged and committed first.
 */
export async function pushItems(ctx: vscode.ExtensionContext, uris: vscode.Uri[]): Promise<void> {
  try {
    await run(ctx, uris);
  } catch (e) {
    await reportError(e);
  }
}

async function run(ctx: vscode.ExtensionContext, uris: vscode.Uri[]): Promise<void> {
  if (uris.length === 0) {
    return;
  }
  const settings = getSettings();

  // 1–2. Identify the selection and its repository.
  const { root, relPaths } = await resolveSelection(uris);

  // Collect changes (ignored files never appear, so .gitignore is respected).
  let changes = await getChanges(root, relPaths);
  if (changes.some((c) => c.kind === 'Conflict')) {
    throw new GfmError('Merge conflict detected in the selected items. Resolve the conflicts first.');
  }
  if (!settings.autoStageSelectedFiles) {
    changes = changes.filter((c) => c.staged);
  }
  if (changes.length === 0) {
    void vscode.window.showInformationMessage(
      settings.autoStageSelectedFiles
        ? 'No changes detected in the selected items. (Files matched by .gitignore are skipped.)'
        : 'No staged changes in the selection. Stage them first, or enable "gitFolderManager.autoStageSelectedFiles".'
    );
    return;
  }

  // Security: warn about secrets before anything leaves the machine.
  if (settings.showSensitiveFileWarning) {
    const safe = await confirmSensitive(root, changes);
    if (!safe) {
      return;
    }
    changes = safe;
    if (changes.length === 0) {
      void vscode.window.showInformationMessage('All selected changes were excluded. Nothing to push.');
      return;
    }
  }

  // 3. Verify GitHub authentication.
  await ensureGitHubAccess();

  // 4. Choose and verify the repository and branch.
  let target = await resolveTarget(ctx, root, { persist: settings.rememberRepository });
  if (!target) {
    return;
  }
  let newBranch = false;
  for (let attempt = 0; ; attempt++) {
    try {
      await validatePushAccess(target.owner, target.repo);
      if (!(await isValidBranchName(root, target.branch))) {
        throw new GfmError(`"${target.branch}" is not a valid branch name.`);
      }
      newBranch = !(await branchExists(target.owner, target.repo, target.branch));
      break;
    } catch (e) {
      const stale = e instanceof GitHubApiError && (e.status === 404 || e.status === 403);
      if (attempt === 0 && stale) {
        void vscode.window.showWarningMessage(`${e.message} Please choose another repository.`);
        const again = await resolveTarget(ctx, root, { forcePick: true, persist: settings.rememberRepository });
        if (!again) {
          return;
        }
        target = again;
        continue;
      }
      throw e;
    }
  }

  // 5. Commit dialog (message), then final confirmation with change preview.
  const message = await askCommitMessage(ctx, changes);
  if (!message) {
    return;
  }
  const confirmed = await confirmPush({
    root,
    target,
    message,
    changes,
    aheadCount: await getAheadCount(root),
    newBranch
  });
  if (!confirmed) {
    return;
  }
  changes = confirmed;

  // 6–7. Stage only the selected changes and commit only those paths.
  const sha = await runWithProgress('Committing…', false, async () => {
    if (settings.autoStageSelectedFiles) {
      await stageChanges(root, changes);
    }
    return commitPaths(root, pathsOf(changes), message);
  });
  await rememberMessage(ctx, message);

  // 8. Push (with retry), 9. notify.
  const pushed = await pushWithRetry(root, target);
  if (!pushed) {
    return;
  }
  const { owner, repo, branch } = target;
  void vscode.window
    .showInformationMessage(
      `Successfully pushed changes to GitHub!\n${owner}/${repo} · ${branch}\nCommit: ${message}`,
      'View on GitHub',
      'Close'
    )
    .then((choice) => {
      if (choice === 'View on GitHub') {
        void vscode.env.openExternal(vscode.Uri.parse(`https://github.com/${owner}/${repo}/commit/${sha}`));
      }
    });
}

async function pushWithRetry(root: string, target: Target): Promise<boolean> {
  let forceNewToken = false;
  for (;;) {
    try {
      const token = await getToken(true, forceNewToken);
      if (!token) {
        throw new GfmError('GitHub sign-in is required.', { login: true });
      }
      await runWithProgress(`Pushing to ${target.owner}/${target.repo}…`, true, (report, signal) => {
        report(`branch ${target.branch}`);
        return pushToGitHub(root, target, token, signal);
      });
      return true;
    } catch (e) {
      if (e instanceof CancelledError) {
        void vscode.window.showWarningMessage('Push cancelled. Your commit is saved locally but was not pushed.');
        return false;
      }
      const text = redact(e instanceof Error ? e.message : String(e));
      const choice = await vscode.window.showErrorMessage(
        `Git Folder Manager: ${text}\n(Your commit is saved locally.)`,
        'Retry'
      );
      if (choice !== 'Retry') {
        return false;
      }
      forceNewToken = e instanceof GfmError && e.login;
    }
  }
}
