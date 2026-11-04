import * as vscode from 'vscode';

const SCOPES = ['repo'];

/**
 * Returns a GitHub token from VS Code's built-in GitHub authentication provider.
 * - interactive=false: only returns a token if one is already available (never prompts).
 * - interactive=true: prompts the user to sign in if needed.
 * - forceNew=true: re-authenticates (used when a token has expired or lost access).
 * The token is held by VS Code's secure storage; this extension never persists it.
 */
export async function getToken(interactive: boolean, forceNew = false): Promise<string | undefined> {
  let options: vscode.AuthenticationGetSessionOptions;
  if (forceNew) {
    options = {
      forceNewSession: { detail: 'Your GitHub sign-in expired or lost access. Sign in again to continue.' }
    };
  } else if (interactive) {
    options = { createIfNone: true };
  } else {
    options = { silent: true };
  }
  const session = await vscode.authentication.getSession('github', SCOPES, options);
  return session?.accessToken;
}

/** Sign in, showing the account picker so the user can switch accounts. */
export async function signIn(): Promise<vscode.AuthenticationSession | undefined> {
  return vscode.authentication.getSession('github', SCOPES, {
    createIfNone: true,
    clearSessionPreference: true
  });
}
