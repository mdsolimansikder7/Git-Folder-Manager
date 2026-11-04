import * as vscode from 'vscode';
import { pickBranch, resolveTarget } from '../dialogs/repositoryDialog';
import { getCurrentBranch } from '../git/gitService';
import { getRepository } from '../github/repositoryService';
import { ensureGitHubAccess } from '../security/permissionManager';
import { getSavedTarget, saveTarget } from '../utils/workspaceUtils';
import { resolveRoot } from './selection';

/**
 * Chooses the GitHub branch that pushes go to. This does not switch your local checkout;
 * new branch names are created on GitHub by the next push.
 */
export async function selectBranch(ctx: vscode.ExtensionContext, uri?: vscode.Uri): Promise<void> {
  const root = await resolveRoot(uri);
  await ensureGitHubAccess();

  const saved = getSavedTarget(ctx, root);
  if (!saved) {
    const target = await resolveTarget(ctx, root, { forcePick: true, persist: true });
    if (target) {
      void vscode.window.showInformationMessage(
        `Push target set to ${target.owner}/${target.repo} (branch: ${target.branch}).`
      );
    }
    return;
  }

  const repo = await getRepository(saved.owner, saved.repo);
  const branch = await pickBranch(saved.owner, saved.repo, {
    defaultBranch: repo.defaultBranch,
    localBranch: await getCurrentBranch(root),
    current: saved.branch
  });
  if (branch) {
    await saveTarget(ctx, root, { ...saved, branch });
    void vscode.window.showInformationMessage(`Push branch is now ${branch} (${saved.owner}/${saved.repo}).`);
  }
}
