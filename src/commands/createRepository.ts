import * as vscode from 'vscode';
import { createRepositoryWizard } from '../dialogs/repositoryDialog';
import { ensureGitHubAccess } from '../security/permissionManager';
import { saveTarget } from '../utils/workspaceUtils';
import { resolveRoot } from './selection';

export async function createRepository(ctx: vscode.ExtensionContext): Promise<void> {
  await ensureGitHubAccess();
  const created = await createRepositoryWizard();
  if (!created) {
    return;
  }
  const { repo, branch } = created;
  const choice = await vscode.window.showInformationMessage(
    `Created ${repo.fullName} (${repo.isPrivate ? 'private' : 'public'}).`,
    'Use for This Project',
    'Open on GitHub'
  );
  if (choice === 'Open on GitHub') {
    void vscode.env.openExternal(vscode.Uri.parse(repo.htmlUrl));
  } else if (choice === 'Use for This Project') {
    const root = await resolveRoot();
    await saveTarget(ctx, root, { owner: repo.owner, repo: repo.name, branch });
    void vscode.window.showInformationMessage(`Push target set to ${repo.fullName} (branch: ${branch}).`);
  }
}
