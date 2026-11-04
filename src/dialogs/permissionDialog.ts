import * as vscode from 'vscode';

export type PermissionChoice = 'allow' | 'allow-always';

/** Explains why GitHub access is needed. VS Code's own sign-in prompt still follows. */
export async function showPermissionDialog(): Promise<PermissionChoice | undefined> {
  const choice = await vscode.window.showInformationMessage(
    'GitHub Permission Required',
    {
      modal: true,
      detail:
        'Git Folder Manager needs permission to access your GitHub repositories.\n\n' +
        'It uses your VS Code GitHub account (scope: "repo") only to list repositories and branches, ' +
        'verify you can push, and push the commits you approve. The token stays in VS Code\'s secure ' +
        'storage; this extension never saves it.'
    },
    'Allow',
    "Allow, Don't Ask Again"
  );
  if (choice === 'Allow') {
    return 'allow';
  }
  return choice ? 'allow-always' : undefined;
}
