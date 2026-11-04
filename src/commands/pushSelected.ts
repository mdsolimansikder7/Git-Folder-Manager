import * as vscode from 'vscode';
import { getSettings } from '../settings/configuration';
import { pickFromDialog, urisFromArgs } from '../utils/fileUtils';
import { pushItems } from './pushPipeline';

/** Pushes any mix of files and folders in one commit. */
export async function pushSelected(ctx: vscode.ExtensionContext, uri?: vscode.Uri, all?: vscode.Uri[]): Promise<void> {
  let uris = urisFromArgs(uri, all);
  if (uris.length === 0) {
    const picked = await pickFromDialog({ files: true, folders: true, many: true, title: 'Select files and folders to push' });
    if (!picked) {
      return;
    }
    uris = picked;
  }
  if (uris.length > 1 && !getSettings().enableMultiSelectPush) {
    void vscode.window.showWarningMessage('Multi-select push is disabled (gitFolderManager.enableMultiSelectPush).');
    return;
  }
  await pushItems(ctx, uris);
}
