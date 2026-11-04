import * as vscode from 'vscode';
import { getSettings } from '../settings/configuration';
import { pickFromDialog, urisFromArgs } from '../utils/fileUtils';
import { pushItems } from './pushPipeline';

export async function pushFile(ctx: vscode.ExtensionContext, uri?: vscode.Uri, all?: vscode.Uri[]): Promise<void> {
  if (!getSettings().enableFilePush) {
    void vscode.window.showWarningMessage('File push is disabled (gitFolderManager.enableFilePush).');
    return;
  }
  let uris = urisFromArgs(uri, all);
  if (uris.length === 0) {
    const active = vscode.window.activeTextEditor?.document.uri;
    if (active && active.scheme === 'file') {
      uris = [active];
    } else {
      const picked = await pickFromDialog({ files: true, folders: false, many: false, title: 'Select a file to push' });
      if (!picked) {
        return;
      }
      uris = picked;
    }
  }
  await pushItems(ctx, uris);
}
