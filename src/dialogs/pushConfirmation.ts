import * as vscode from 'vscode';
import { Change, getLineStats, kindLetter } from '../git/gitStatus';
import { getSettings, isSuppressed, suppress } from '../settings/configuration';
import { Target } from '../utils/workspaceUtils';
import { uriForRepoPath } from '../utils/fileUtils';

export interface ConfirmArgs {
  root: string;
  target: Target;
  message: string;
  changes: Change[];
  aheadCount: number;
  newBranch: boolean;
}

const MAX_LISTED = 12;

export async function openDiff(root: string, c: Change): Promise<void> {
  const uri = uriForRepoPath(root, c.path);
  try {
    await vscode.commands.executeCommand('git.openChange', uri);
  } catch {
    await vscode.window.showTextDocument(uri, { preview: true, preserveFocus: true }).then(undefined, () => undefined);
  }
}

interface ReviewItem extends vscode.QuickPickItem {
  change: Change;
}

/** Multi-select list of changes (with +/- counts and a diff button). Returns the kept subset. */
export async function reviewChanges(root: string, changes: Change[]): Promise<Change[] | undefined> {
  const stats = await getLineStats(root, changes.map((c) => c.path));
  const items: ReviewItem[] = changes.map((c) => {
    const s = stats.get(c.path);
    const counts = s ? `  +${s.added} −${s.removed}` : '';
    return {
      label: c.path,
      description: `${c.kind}${c.origPath ? ` (from ${c.origPath})` : ''}${counts}`,
      picked: true,
      change: c,
      buttons: [{ iconPath: new vscode.ThemeIcon('diff'), tooltip: 'Open diff' }]
    };
  });

  return new Promise<Change[] | undefined>((resolve) => {
    const qp = vscode.window.createQuickPick<ReviewItem>();
    let accepted = false;
    qp.title = 'Review Changes — untick anything you do not want to push';
    qp.canSelectMany = true;
    qp.ignoreFocusOut = true;
    qp.items = items;
    qp.selectedItems = items;
    qp.onDidTriggerItemButton((e) => void openDiff(root, e.item.change));
    qp.onDidAccept(() => {
      accepted = true;
      resolve(qp.selectedItems.map((i) => i.change));
      qp.hide();
    });
    qp.onDidHide(() => {
      if (!accepted) {
        resolve(undefined);
      }
      qp.dispose();
    });
    qp.show();
  });
}

function buildDetail(a: ConfirmArgs, changes: Change[]): string {
  const lines = [
    `Repository: ${a.target.owner}/${a.target.repo}`,
    `Branch: ${a.target.branch}${a.newBranch ? '  (new — will be created from your current commit)' : ''}`,
    `Commit message: ${a.message}`,
    '',
    `Changes (${changes.length}):`,
    ...changes.slice(0, MAX_LISTED).map((c) => `  ${kindLetter(c.kind)}  ${c.path}`)
  ];
  if (changes.length > MAX_LISTED) {
    lines.push(`  …and ${changes.length - MAX_LISTED} more`);
  }
  if (a.aheadCount > 0) {
    lines.push('', `Note: ${a.aheadCount} earlier local commit(s) not yet on GitHub will be pushed too.`);
  }
  return lines.join('\n');
}

/**
 * Final confirmation. Returns the changes to commit (possibly reduced via "Review Changes…"),
 * or undefined if cancelled. "Don't ask again" skips this dialog only — never authentication,
 * access checks or the sensitive-file warning. Pushing to a branch that does not exist yet
 * always asks, so a typo cannot silently create a branch.
 */
export async function confirmPush(a: ConfirmArgs): Promise<Change[] | undefined> {
  let changes = a.changes;
  for (;;) {
    const skip = !getSettings().confirmBeforePush || isSuppressed('pushConfirmation');
    if (skip && !a.newBranch) {
      return changes;
    }
    const go = a.newBranch ? 'Create Branch, Commit & Push' : 'Commit & Push';
    const buttons = [go, 'Review Changes…'];
    if (!a.newBranch) {
      buttons.push("Commit & Push, Don't Ask Again");
    }
    const choice = await vscode.window.showInformationMessage(
      'Push Changes to GitHub',
      { modal: true, detail: buildDetail(a, changes) },
      ...buttons
    );
    if (!choice) {
      return undefined;
    }
    if (choice === 'Review Changes…') {
      const kept = await reviewChanges(a.root, changes);
      if (kept && kept.length > 0) {
        changes = kept;
      }
      continue;
    }
    if (choice.includes("Don't Ask Again")) {
      await suppress('pushConfirmation');
    }
    return changes;
  }
}
