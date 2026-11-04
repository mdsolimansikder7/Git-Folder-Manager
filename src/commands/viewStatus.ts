import * as vscode from 'vscode';
import { openDiff } from '../dialogs/pushConfirmation';
import { Change, getChanges, getLineStats, kindLetter } from '../git/gitStatus';
import { pickWorkspaceFolder } from '../utils/workspaceUtils';
import { CancelledError } from '../utils/errorHandler';
import { resolveSelection } from './selection';

interface StatusItem extends vscode.QuickPickItem {
  change?: Change;
}

/** Lists changes (status, staged/unstaged, +/- lines) for the items, or the whole workspace. */
export async function viewStatus(uris: vscode.Uri[]): Promise<void> {
  let targets = uris;
  if (targets.length === 0) {
    const folder = await pickWorkspaceFolder();
    if (!folder) {
      throw new CancelledError();
    }
    targets = [folder.uri];
  }
  const { root, relPaths } = await resolveSelection(targets);
  const changes = await getChanges(root, relPaths);
  if (changes.length === 0) {
    void vscode.window.showInformationMessage('No changes — the selected items match the last commit.');
    return;
  }
  const stats = await getLineStats(root, changes.map((c) => c.path));

  const counts = new Map<string, number>();
  for (const c of changes) {
    counts.set(c.kind, (counts.get(c.kind) ?? 0) + 1);
  }
  const summary = [...counts.entries()].map(([k, n]) => `${n} ${k.toLowerCase()}`).join(' · ');

  const items: StatusItem[] = changes.map((c) => {
    const s = stats.get(c.path);
    const state = [c.staged ? 'staged' : '', c.unstaged ? 'unstaged' : ''].filter(Boolean).join(' + ');
    return {
      label: `${kindLetter(c.kind)}  ${c.path}`,
      description: `${c.kind}${state ? ` · ${state}` : ''}${s ? `  +${s.added} −${s.removed}` : ''}`,
      detail: c.origPath ? `renamed from ${c.origPath}` : undefined,
      change: c
    };
  });

  const picked = await vscode.window.showQuickPick(items, {
    title: `Git status — ${summary}`,
    placeHolder: 'Select a file to open its diff',
    matchOnDescription: true
  });
  if (picked?.change) {
    await openDiff(root, picked.change);
  }
}
