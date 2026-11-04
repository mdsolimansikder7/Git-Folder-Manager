import * as vscode from 'vscode';
import { openSettings, resetDialogPreferences } from './commands/account';
import { createRepository } from './commands/createRepository';
import { openManager } from './commands/openManager';
import { pushFile } from './commands/pushFile';
import { pushFolder } from './commands/pushFolder';
import { pushSelected } from './commands/pushSelected';
import { pushWorkspace } from './commands/pushWorkspace';
import { selectBranch } from './commands/selectBranch';
import { selectRepository } from './commands/selectRepository';
import { viewStatus } from './commands/viewStatus';
import { urisFromArgs } from './utils/fileUtils';
import { reportError } from './utils/errorHandler';
import { registerManagerView } from './views/managerView';

export function activate(ctx: vscode.ExtensionContext): void {
  const register = (id: string, handler: (...args: any[]) => Promise<void>): void => {
    ctx.subscriptions.push(
      vscode.commands.registerCommand(id, async (...args: unknown[]) => {
        try {
          await handler(...args);
        } catch (e) {
          await reportError(e);
        }
      })
    );
  };

  // Sidebar (Activity Bar) panel.
  registerManagerView(ctx);

  // Explorer commands receive (clickedUri, allSelectedUris).
  register('gitFolderManager.pushFolder', (uri?: vscode.Uri, all?: vscode.Uri[]) => pushFolder(ctx, uri, all));
  register('gitFolderManager.pushFile', (uri?: vscode.Uri, all?: vscode.Uri[]) => pushFile(ctx, uri, all));
  register('gitFolderManager.pushSelected', (uri?: vscode.Uri, all?: vscode.Uri[]) => pushSelected(ctx, uri, all));
  register('gitFolderManager.pushWorkspace', () => pushWorkspace(ctx));
  register('gitFolderManager.selectRepository', (uri?: vscode.Uri) => selectRepository(ctx, uri));
  register('gitFolderManager.selectBranch', (uri?: vscode.Uri) => selectBranch(ctx, uri));
  register('gitFolderManager.createRepository', () => createRepository(ctx));
  register('gitFolderManager.viewGitStatus', (uri?: vscode.Uri, all?: vscode.Uri[]) => viewStatus(urisFromArgs(uri, all)));
  register('gitFolderManager.viewChanges', () => viewStatus([]));
  register('gitFolderManager.openSettings', () => openSettings());
  register('gitFolderManager.resetDialogPreferences', () => resetDialogPreferences());
  register('gitFolderManager.openManager', (uri?: vscode.Uri) => openManager(uri));
}

export function deactivate(): void {
  // nothing to clean up
}