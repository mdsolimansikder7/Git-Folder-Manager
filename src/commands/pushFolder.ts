import * as vscode from 'vscode';
import { getSettings } from '../settings/configuration';
import { pickFromDialog, urisFromArgs } from '../utils/fileUtils';
import { pushItems } from './pushPipeline';

export async function pushFolder(ctx: vscode.ExtensionContext, uri?: vscode.Uri, all?: vscode.Uri[]): Promise<void> {
  if (!getSettings().enableFolderPush) {
    void vscode.window.showWarningMessage('Folder push is disabled (gitFolderManager.enableFolderPush).');
    return;
  }
  let uris = urisFromArgs(uri, all);
  if (uris.length === 0) {
    const picked = await pickFromDialog({ files: false, folders: true, many: false, title: 'Select a folder to push' });
    if (!picked) {
      return;
    }
    uris = picked;
  }
  await pushItems(ctx, uris);
}
