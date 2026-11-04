import * as vscode from 'vscode';
import { pickWorkspaceFolder } from '../utils/workspaceUtils';
import { pushItems } from './pushPipeline';

export async function pushWorkspace(ctx: vscode.ExtensionContext): Promise<void> {
  const folder = await pickWorkspaceFolder();
  if (folder) {
    await pushItems(ctx, [folder.uri]);
  }
}
