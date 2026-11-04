import { ghPaginate, ghRequest } from './githubApi';
import { GitHubApiError } from './githubApi';

const enc = encodeURIComponent;

export async function listBranches(owner: string, repo: string): Promise<string[]> {
  const branches = await ghPaginate<{ name: string }>(`/repos/${enc(owner)}/${enc(repo)}/branches`, 3);
  return branches.map((b) => b.name);
}

export async function branchExists(owner: string, repo: string, branch: string): Promise<boolean> {
  try {
    // Branch names may contain "/", so encode each segment but keep the separators.
    const safe = branch.split('/').map(enc).join('/');
    await ghRequest(`/repos/${enc(owner)}/${enc(repo)}/branches/${safe}`);
    return true;
  } catch (e) {
    if (e instanceof GitHubApiError && e.status === 404) {
      return false;
    }
    throw e;
  }
}
