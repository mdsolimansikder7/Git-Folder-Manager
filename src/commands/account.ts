import * as vscode from 'vscode';
import { signIn } from '../github/githubAuth';
import { forgetSavedData } from '../security/permissionManager';
import { resetDontAskAgain } from '../settings/configuration';

export async function githubLogin(): Promise<void> {
  const session = await signIn();
  if (session) {
    void vscode.window.showInformationMessage(`Signed in to GitHub as ${session.account.label}.`);
  }
}

/**
 * VS Code does not let extensions sign an account out, so we explain where to do it and
 * offer to forget everything this extension itself remembers.
 */
export async function githubLogout(ctx: vscode.ExtensionContext): Promise<void> {
  const choice = await vscode.window.showInformationMessage(
    'GitHub Logout',
    {
      modal: true,
      detail:
        'VS Code owns your GitHub sign-in. To sign out, open the Accounts menu (bottom-left) → your GitHub ' +
        'account → Sign Out, or use "Manage Trusted Extensions" to revoke this extension.\n\n' +
        'I can also forget what Git Folder Manager remembers: chosen repositories per project and commit message history.'
    },
    'Forget Saved Data'
  );
  if (choice === 'Forget Saved Data') {
    await forgetSavedData(ctx);
    void vscode.window.showInformationMessage('Saved repositories and commit history were cleared.');
  }
}

export async function resetDialogPreferences(): Promise<void> {
  await resetDontAskAgain();
  void vscode.window.showInformationMessage('All "Don\'t ask again" preferences were reset.');
}

export async function openSettings(): Promise<void> {
  await vscode.commands.executeCommand('workbench.action.openSettings', 'gitFolderManager');
}
