import { runGit } from './gitService';

/**
 * Commits only the given paths. `--only` ignores anything else that happens to be staged,
 * so unrelated staged work is left exactly as it was. Returns the new commit SHA.
 */
export async function commitPaths(root: string, paths: string[], message: string): Promise<string> {
  await runGit(root, ['commit', '--only', '-m', message, '--', ...paths]);
  return (await runGit(root, ['rev-parse', 'HEAD'])).trim();
}
