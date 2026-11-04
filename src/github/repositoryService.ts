import { ghPaginate, ghRequest } from './githubApi';

export interface RepoInfo {
  owner: string;
  name: string;
  fullName: string;
  isPrivate: boolean;
  defaultBranch: string;
  description: string;
  htmlUrl: string;
  canPush: boolean;
}

export interface OwnerInfo {
  login: string;
  isUser: boolean;
}

interface RawRepo {
  owner: { login: string };
  name: string;
  full_name: string;
  private: boolean;
  default_branch: string;
  description: string | null;
  html_url: string;
  permissions?: { push?: boolean };
}

function toInfo(r: RawRepo): RepoInfo {
  return {
    owner: r.owner.login,
    name: r.name,
    fullName: r.full_name,
    isPrivate: r.private,
    defaultBranch: r.default_branch,
    description: r.description ?? '',
    htmlUrl: r.html_url,
    canPush: r.permissions?.push ?? false
  };
}

export async function listRepositories(): Promise<RepoInfo[]> {
  const raw = await ghPaginate<RawRepo>(
    '/user/repos?sort=updated&affiliation=owner,collaborator,organization_member',
    3
  );
  return raw.map(toInfo);
}

export async function getRepository(owner: string, name: string): Promise<RepoInfo> {
  return toInfo(await ghRequest<RawRepo>(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`));
}

export async function listOwners(): Promise<OwnerInfo[]> {
  const me = await ghRequest<{ login: string }>('/user');
  const orgs = await ghPaginate<{ login: string }>('/user/orgs', 1);
  return [{ login: me.login, isUser: true }, ...orgs.map((o) => ({ login: o.login, isUser: false }))];
}

export async function createRepository(opts: {
  owner: OwnerInfo;
  name: string;
  isPrivate: boolean;
  description?: string;
}): Promise<RepoInfo> {
  const path = opts.owner.isUser ? '/user/repos' : `/orgs/${encodeURIComponent(opts.owner.login)}/repos`;
  const raw = await ghRequest<RawRepo>(path, {
    method: 'POST',
    body: {
      name: opts.name,
      private: opts.isPrivate,
      description: opts.description || undefined,
      auto_init: false
    }
  });
  return toInfo(raw);
}
