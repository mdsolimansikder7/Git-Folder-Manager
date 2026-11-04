import { runGit } from './gitService';
import { Target } from '../utils/workspaceUtils';

/**
 * Pushes HEAD to <owner>/<repo>@<branch> on github.com. Never forces.
 * The token travels in git's environment (not on the command line) and is never stored.
 */
export async function pushToGitHub(
  root: string,
  target: Target,
  token: string,
  signal?: AbortSignal
): Promise<void> {
  const url = `https://github.com/${target.owner}/${target.repo}.git`;
  const basic = Buffer.from(`x-access-token:${token}`).toString('base64');
  await runGit(root, ['push', url, `HEAD:refs/heads/${target.branch}`], {
    signal,
    env: {
      GIT_CONFIG_COUNT: '2',
      GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader',
      GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${basic}`,
      GIT_CONFIG_KEY_1: 'credential.helper',
      GIT_CONFIG_VALUE_1: ''
    }
  });
}
