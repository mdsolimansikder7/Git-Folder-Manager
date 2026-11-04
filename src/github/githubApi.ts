import { GfmError } from '../utils/errorHandler';
import { getToken } from './githubAuth';

const API = 'https://api.github.com';

export class GitHubApiError extends GfmError {
  constructor(message: string, public readonly status: number, opts: { login?: boolean } = {}) {
    super(message, opts);
    this.name = 'GitHubApiError';
  }
}

interface RequestInit2 {
  method?: string;
  body?: unknown;
}

export async function ghRequest<T>(path: string, init: RequestInit2 = {}, retried = false): Promise<T> {
  const token = await getToken(true);
  if (!token) {
    throw new GfmError('GitHub sign-in is required.', { login: true });
  }

  let res: Response;
  try {
    res = await fetch(`${API}${path}`, {
      method: init.method ?? 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'git-folder-manager-vscode',
        ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {})
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined
    });
  } catch {
    throw new GfmError('Network connection failure. Could not reach api.github.com.');
  }

  if (res.status === 401 && !retried) {
    // Token expired or revoked: re-authenticate once and retry.
    await getToken(true, true);
    return ghRequest<T>(path, init, true);
  }

  if (!res.ok) {
    let detail = '';
    try {
      const data = (await res.json()) as { message?: string; errors?: Array<{ message?: string }> };
      detail = [data.message, ...(data.errors ?? []).map((e) => e.message)].filter(Boolean).join(' — ');
    } catch {
      // ignore body parse errors
    }
    if (res.status === 401) {
      throw new GitHubApiError('GitHub authentication failed.', 401, { login: true });
    }
    if (res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0') {
      throw new GitHubApiError('GitHub API rate limit reached. Try again later.', 403);
    }
    if (res.status === 403) {
      throw new GitHubApiError(`Permission denied by GitHub. ${detail}`.trim(), 403, { login: true });
    }
    if (res.status === 404) {
      throw new GitHubApiError('Repository or branch not found, or you do not have access.', 404);
    }
    throw new GitHubApiError(`GitHub API error ${res.status}${detail ? `: ${detail}` : ''}`, res.status);
  }

  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}

/** Fetches up to `maxPages` pages (100 items each). */
export async function ghPaginate<T>(path: string, maxPages = 3): Promise<T[]> {
  const all: T[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const sep = path.includes('?') ? '&' : '?';
    const items = await ghRequest<T[]>(`${path}${sep}per_page=100&page=${page}`);
    all.push(...items);
    if (items.length < 100) {
      break;
    }
  }
  return all;
}
