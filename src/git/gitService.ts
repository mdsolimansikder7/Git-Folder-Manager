import { execFile } from 'child_process';
import * as path from 'path';
import { CancelledError, explainGitError, GfmError } from '../utils/errorHandler';

export interface GitOptions {
  env?: NodeJS.ProcessEnv;
  signal?: AbortSignal;
}

/**
 * Runs git without a shell (arguments are never interpreted), in English (LC_ALL=C) so
 * error messages can be recognised, and without ever prompting on the terminal.
 */
export function runGit(cwd: string, args: string[], opts: GitOptions = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      args,
      {
        cwd,
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C', ...opts.env },
        maxBuffer: 64 * 1024 * 1024,
        signal: opts.signal,
        windowsHide: true
      },
      (error, stdout, stderr) => {
        if (error) {
          if (opts.signal?.aborted) {
            reject(new CancelledError());
            return;
          }
          reject(explainGitError(error as NodeJS.ErrnoException, String(stderr)));
          return;
        }
        resolve(String(stdout));
      }
    );
  });
}

export async function getRepoRoot(cwd: string): Promise<string> {
  const out = await runGit(cwd, ['rev-parse', '--show-toplevel']);
  return path.resolve(out.trim());
}

/** Current local branch, or undefined when HEAD is detached. */
export async function getCurrentBranch(root: string): Promise<string | undefined> {
  try {
    const out = await runGit(root, ['symbolic-ref', '--short', 'HEAD']);
    return out.trim() || undefined;
  } catch {
    return undefined;
  }
}

export interface RepoSlug {
  owner: string;
  name: string;
}

const GITHUB_REMOTE = /github\.com[:/]([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/;

/** owner/name of the 'origin' remote when it points at github.com. */
export async function getOriginSlug(root: string): Promise<RepoSlug | undefined> {
  try {
    const url = (await runGit(root, ['remote', 'get-url', 'origin'])).trim();
    const m = GITHUB_REMOTE.exec(url);
    return m ? { owner: m[1], name: m[2] } : undefined;
  } catch {
    return undefined;
  }
}

/** Number of local commits not yet on the upstream branch (0 if unknown). */
export async function getAheadCount(root: string): Promise<number> {
  try {
    const out = await runGit(root, ['rev-list', '--count', '@{u}..HEAD']);
    return parseInt(out.trim(), 10) || 0;
  } catch {
    return 0;
  }
}

export async function isValidBranchName(root: string, name: string): Promise<boolean> {
  if (!name || name.startsWith('-')) {
    return false;
  }
  try {
    await runGit(root, ['check-ref-format', `refs/heads/${name}`]);
    return true;
  } catch (e) {
    if (e instanceof GfmError && e.message.startsWith('Git is not installed')) {
      throw e;
    }
    return false;
  }
}
