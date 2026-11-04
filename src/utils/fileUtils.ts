import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { GfmError } from './errorHandler';

/** Context-menu commands receive (clickedUri, allSelectedUris). */
export function urisFromArgs(uri?: vscode.Uri, all?: vscode.Uri[]): vscode.Uri[] {
  if (Array.isArray(all) && all.length > 0) {
    return all;
  }
  return uri ? [uri] : [];
}

export async function pickFromDialog(opts: {
  files: boolean;
  folders: boolean;
  many: boolean;
  title: string;
}): Promise<vscode.Uri[] | undefined> {
  const result = await vscode.window.showOpenDialog({
    canSelectFiles: opts.files,
    canSelectFolders: opts.folders,
    canSelectMany: opts.many,
    defaultUri: vscode.workspace.workspaceFolders?.[0]?.uri,
    title: opts.title,
    openLabel: 'Select'
  });
  return result && result.length > 0 ? result : undefined;
}

async function realpathSafe(p: string): Promise<string> {
  try {
    return await fs.promises.realpath(p);
  } catch {
    return path.resolve(p);
  }
}

/** Directory to run git in for a selected item (the item itself if a folder, else its parent). */
export async function directoryOf(uri: vscode.Uri): Promise<string> {
  if (uri.scheme !== 'file') {
    throw new GfmError('Only local files and folders can be pushed.');
  }
  try {
    const stat = await fs.promises.stat(uri.fsPath);
    return stat.isDirectory() ? uri.fsPath : path.dirname(uri.fsPath);
  } catch {
    throw new GfmError(`Cannot read "${uri.fsPath}". It may have been moved or deleted.`);
  }
}

/** Repository-relative, forward-slash path ("." for the repo root). */
export async function toRepoRelative(root: string, fsPath: string): Promise<string> {
  const [realRoot, realItem] = await Promise.all([realpathSafe(root), realpathSafe(fsPath)]);
  const rel = path.relative(realRoot, realItem);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new GfmError(`"${fsPath}" is outside the Git repository.`);
  }
  return rel === '' ? '.' : rel.split(path.sep).join('/');
}

export function uriForRepoPath(root: string, relPath: string): vscode.Uri {
  return vscode.Uri.file(path.join(root, ...relPath.split('/')));
}
