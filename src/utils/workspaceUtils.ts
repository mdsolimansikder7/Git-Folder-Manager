import * as vscode from 'vscode';
import { GfmError } from './errorHandler';

export interface Target {
  owner: string;
  repo: string;
  branch: string;
}

const TARGET_PREFIX = 'gfm.target:';

export function getSavedTarget(ctx: vscode.ExtensionContext, root: string): Target | undefined {
  return ctx.workspaceState.get<Target>(TARGET_PREFIX + root);
}

export async function saveTarget(ctx: vscode.ExtensionContext, root: string, target: Target): Promise<void> {
  await ctx.workspaceState.update(TARGET_PREFIX + root, target);
}

export async function clearSavedTargets(ctx: vscode.ExtensionContext): Promise<void> {
  for (const key of ctx.workspaceState.keys()) {
    if (key.startsWith(TARGET_PREFIX)) {
      await ctx.workspaceState.update(key, undefined);
    }
  }
}

export async function pickWorkspaceFolder(): Promise<vscode.WorkspaceFolder | undefined> {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    throw new GfmError('Open a folder or workspace first.');
  }
  if (folders.length === 1) {
    return folders[0];
  }
  return vscode.window.showWorkspaceFolderPick({ placeHolder: 'Select a workspace folder' });
}
