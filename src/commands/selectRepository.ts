import * as vscode from 'vscode';
import { resolveTarget } from '../dialogs/repositoryDialog';
import { ensureGitHubAccess } from '../security/permissionManager';
import { resolveRoot } from './selection';

export async function selectRepository(ctx: vscode.ExtensionContext, uri?: vscode.Uri): Promise<void> {
  const root = await resolveRoot(uri);
  await ensureGitHubAccess();
  const target = await resolveTarget(ctx, root, { forcePick: true, persist: true });
  if (target) {
    void vscode.window.showInformationMessage(
      `Push target set to ${target.owner}/${target.repo} (branch: ${target.branch}).`
    );
  }
}
