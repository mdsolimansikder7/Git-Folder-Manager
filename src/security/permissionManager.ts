import * as vscode from 'vscode';
import { showPermissionDialog } from '../dialogs/permissionDialog';
import { getToken } from '../github/githubAuth';
import { getRepository } from '../github/repositoryService';
import { isSuppressed, suppress } from '../settings/configuration';
import { CancelledError, GfmError } from '../utils/errorHandler';
import { clearSavedTargets } from '../utils/workspaceUtils';

/**
 * Makes sure we have a GitHub token. We only ask when needed: if VS Code already has a
 * session for this extension nothing is shown. "Don't ask again" only hides our explanatory
 * dialog; VS Code's own sign-in/consent prompt is always shown when access is missing.
 */
export async function ensureGitHubAccess(): Promise<string> {
  let token = await getToken(false);
  if (!token) {
    if (!isSuppressed('permissionReminder')) {
      const choice = await showPermissionDialog();
      if (!choice) {
        throw new CancelledError();
      }
      if (choice === 'allow-always') {
        await suppress('permissionReminder');
      }
    }
    token = await getToken(true);
  }
  if (!token) {
    throw new GfmError('GitHub sign-in is required to continue.', { login: true });
  }
  return token;
}

/** Verifies the repository exists and the signed-in account can push to it. */
export async function validatePushAccess(owner: string, repo: string): Promise<void> {
  const info = await getRepository(owner, repo);
  if (!info.canPush) {
    throw new GfmError(`You do not have push access to ${info.fullName}.`);
  }
}

/** Forgets what this extension remembers (repositories per project, message history). */
export async function forgetSavedData(ctx: vscode.ExtensionContext): Promise<void> {
  await clearSavedTargets(ctx);
  await ctx.globalState.update('gfm.commitHistory', undefined);
}
