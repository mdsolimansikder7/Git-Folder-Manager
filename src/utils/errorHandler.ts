import * as vscode from 'vscode';

/** A user-facing error. `login` means re-authenticating may fix it. */
export class GfmError extends Error {
  public readonly login: boolean;
  constructor(message: string, opts: { login?: boolean } = {}) {
    super(message);
    this.name = 'GfmError';
    this.login = opts.login ?? false;
  }
}

/** Thrown when the user cancels or aborts an operation. Never shown as an error. */
export class CancelledError extends Error {
  constructor() {
    super('Cancelled');
    this.name = 'CancelledError';
  }
}

/** Strips anything that looks like a credential from text that may be shown or logged. */
export function redact(text: string): string {
  return text
    .replace(/(gh[pousr]_|github_pat_)[A-Za-z0-9_]+/g, '$1***')
    .replace(/(AUTHORIZATION:\s*basic\s+)\S+/gi, '$1***')
    .replace(/x-access-token:[^@\s]+@/g, 'x-access-token:***@');
}

/** Turns a failed git invocation into a friendly error. */
export function explainGitError(error: NodeJS.ErrnoException, stderr: string): GfmError {
  const raw = redact(`${stderr || ''}\n${error.message || ''}`);
  const text = raw.toLowerCase();

  if (error.code === 'ENOENT') {
    return new GfmError('Git is not installed (or not on your PATH). Install Git and restart VS Code.');
  }
  if (text.includes('not a git repository')) {
    return new GfmError('This folder is not inside a Git repository. Run "git init" or open a cloned project.');
  }
  if (
    text.includes('authentication failed') ||
    text.includes('invalid username or password') ||
    text.includes('could not read username') ||
    text.includes('bad credentials') ||
    text.includes('requested url returned error: 401')
  ) {
    return new GfmError('GitHub authentication failed. Your sign-in may have expired.', { login: true });
  }
  if (text.includes('gh006') || text.includes('protected branch')) {
    return new GfmError('The target branch is protected. Push to another branch and open a pull request instead.');
  }
  if (text.includes('repository not found')) {
    return new GfmError('Repository not found, or you do not have access to it.', { login: true });
  }
  if (text.includes('permission to') && text.includes('denied')) {
    return new GfmError('Permission denied: your GitHub account cannot push to this repository.', { login: true });
  }
  if (text.includes('requested url returned error: 403')) {
    return new GfmError('Permission denied (403). Check repository access and organization SSO approval.', { login: true });
  }
  if (text.includes('non-fast-forward') || text.includes('fetch first') || text.includes('[rejected]')) {
    return new GfmError('Push rejected: the remote branch has commits you do not have locally. Pull/merge first, then try again.');
  }
  if (text.includes('could not resolve host') || text.includes('unable to access') || text.includes('timed out')) {
    return new GfmError('Network connection failure. Check your internet connection and try again.');
  }
  if (text.includes('partial commit during a merge') || text.includes('unmerged') || text.includes('merge conflict')) {
    return new GfmError('A merge is in progress or there are merge conflicts. Resolve them first, then try again.');
  }
  if (text.includes('please tell me who you are') || text.includes('empty ident') || text.includes('unable to auto-detect email')) {
    return new GfmError('Git needs your identity. Run: git config --global user.name "Your Name" and git config --global user.email "you@example.com"');
  }
  if (text.includes('nothing to commit') || text.includes('no changes added')) {
    return new GfmError('No changes detected to commit.');
  }
  if (text.includes('not a valid ref') || text.includes('src refspec') || text.includes('does not match any')) {
    return new GfmError('Nothing to push yet: this repository has no commits.');
  }
  const first = raw.trim().split('\n').filter(Boolean).slice(0, 4).join('\n');
  return new GfmError(`Git command failed:\n${first.slice(0, 600)}`);
}

export async function reportError(err: unknown): Promise<void> {
  if (err instanceof CancelledError) {
    return;
  }
  const message = redact(err instanceof Error ? err.message : String(err));
  if (err instanceof GfmError && err.login) {
    const pick = await vscode.window.showErrorMessage(`Git Folder Manager: ${message}`, 'Sign In Again');
    if (pick === 'Sign In Again') {
      await vscode.commands.executeCommand('gitFolderManager.githubLogin');
    }
    return;
  }
  void vscode.window.showErrorMessage(`Git Folder Manager: ${message}`);
}
