import * as vscode from 'vscode';
import { getRepoRoot } from '../git/gitService';
import { directoryOf, toRepoRelative } from '../utils/fileUtils';
import { GfmError } from '../utils/errorHandler';
import { pickWorkspaceFolder } from '../utils/workspaceUtils';
import { CancelledError } from '../utils/errorHandler';

export interface Selection {
  /** Absolute path of the Git repository root. */
  root: string;
  /** Selected items, relative to the root ("." = the whole repository). */
  relPaths: string[];
}

/** Identifies the Git repository for the selected items and their repo-relative paths. */
export async function resolveSelection(uris: vscode.Uri[]): Promise<Selection> {
  if (uris.length === 0) {
    throw new GfmError('Nothing is selected.');
  }
  const roots = new Set<string>();
  for (const uri of uris) {
    roots.add(await getRepoRoot(await directoryOf(uri)));
  }
  if (roots.size > 1) {
    throw new GfmError('The selected items belong to different Git repositories. Select items from one repository at a time.');
  }
  const root = [...roots][0];
  const relPaths = await Promise.all(uris.map((u) => toRepoRelative(root, u.fsPath)));
  return { root, relPaths: [...new Set(relPaths)] };
}

/** Repository root for an optional item, falling back to the (picked) workspace folder. */
export async function resolveRoot(uri?: vscode.Uri): Promise<string> {
  if (uri) {
    return (await resolveSelection([uri])).root;
  }
  const folder = await pickWorkspaceFolder();
  if (!folder) {
    throw new CancelledError();
  }
  return (await resolveSelection([folder.uri])).root;
}
