import * as vscode from 'vscode';

/** Hub listing every Git Folder Manager action. */
export async function openManager(uri?: vscode.Uri): Promise<void> {
  const items: Array<vscode.QuickPickItem & { command: string; withUri?: boolean }> = [
    { label: '$(cloud-upload) Push this item', description: uri ? uri.fsPath : 'choose files/folders', command: 'gitFolderManager.pushSelected', withUri: true },
    { label: '$(repo) Select GitHub Repository', command: 'gitFolderManager.selectRepository', withUri: true },
    { label: '$(git-branch) Select Branch', command: 'gitFolderManager.selectBranch', withUri: true },
    { label: '$(add) Create Repository', command: 'gitFolderManager.createRepository' },
    { label: '$(diff) View Git Status', command: 'gitFolderManager.viewGitStatus', withUri: true },
    { label: '$(github) GitHub Login / Switch Account', command: 'gitFolderManager.githubLogin' },
    { label: '$(sign-out) GitHub Logout', command: 'gitFolderManager.githubLogout' },
    { label: '$(settings-gear) Settings', command: 'gitFolderManager.openSettings' },
    { label: '$(discard) Reset Dialog Preferences', command: 'gitFolderManager.resetDialogPreferences' }
  ];
  const picked = await vscode.window.showQuickPick(items, { title: 'Git Folder Manager', placeHolder: 'Choose an action' });
  if (picked) {
    await (picked.withUri && uri
      ? vscode.commands.executeCommand(picked.command, uri)
      : vscode.commands.executeCommand(picked.command));
  }
}
