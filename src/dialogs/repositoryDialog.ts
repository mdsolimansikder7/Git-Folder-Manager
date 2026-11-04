import * as vscode from 'vscode';
import { getCurrentBranch, getOriginSlug, RepoSlug } from '../git/gitService';
import { listBranches } from '../github/branchService';
import { createRepository, getRepository, listOwners, listRepositories, RepoInfo } from '../github/repositoryService';
import { getSettings, isSuppressed, suppress } from '../settings/configuration';
import { GfmError } from '../utils/errorHandler';
import { getSavedTarget, saveTarget, Target } from '../utils/workspaceUtils';

const BRANCH_RX = /^[A-Za-z0-9._/-]+$/;

interface RepoItem extends vscode.QuickPickItem {
  action: 'origin' | 'create' | 'repo';
  repo?: RepoInfo;
  /** Set when the user pressed "don't ask again": use origin + automatic branch. */
  auto?: boolean;
}

/** Repository picker with search (type to filter) and a refresh button. */
async function pickRepository(origin?: RepoSlug): Promise<RepoItem | undefined> {
  return new Promise<RepoItem | undefined>((resolve) => {
    const qp = vscode.window.createQuickPick<RepoItem>();
    let done = false;
    const finish = (v: RepoItem | undefined): void => {
      if (!done) {
        done = true;
        resolve(v);
      }
      qp.dispose();
    };

    qp.title = 'Select GitHub Repository';
    qp.placeholder = 'Search your repositories…';
    qp.matchOnDescription = true;
    qp.ignoreFocusOut = true;
    const refresh = { iconPath: new vscode.ThemeIcon('refresh'), tooltip: 'Refresh repository list' };
    const mute = { iconPath: new vscode.ThemeIcon('bell-slash'), tooltip: "Don't ask again — use 'origin' automatically" };
    qp.buttons = origin ? [refresh, mute] : [refresh];

    const head: RepoItem[] = [];
    if (origin) {
      head.push({ label: `$(repo) Use origin: ${origin.owner}/${origin.name}`, action: 'origin' });
    }
    head.push({ label: '$(add) Create new repository…', action: 'create' });
    qp.items = head;

    const load = async (): Promise<void> => {
      qp.busy = true;
      try {
        const repos = await listRepositories();
        qp.items = [
          ...head,
          { label: 'Your repositories', kind: vscode.QuickPickItemKind.Separator, action: 'repo' },
          ...repos.map<RepoItem>((r) => ({
            label: `$(${r.isPrivate ? 'lock' : 'repo'}) ${r.fullName}`,
            description: r.canPush ? r.description : `read-only ${r.description}`.trim(),
            action: 'repo',
            repo: r
          }))
        ];
      } catch (e) {
        void vscode.window.showErrorMessage(`Could not load repositories: ${e instanceof Error ? e.message : String(e)}`);
      } finally {
        qp.busy = false;
      }
    };

    qp.onDidTriggerButton(async (b) => {
      if (b === refresh) {
        await load();
      } else {
        await suppress('repositorySelection');
        finish({ label: 'origin', action: 'origin', auto: true });
      }
    });
    qp.onDidAccept(() => {
      const picked = qp.selectedItems[0];
      if (picked && picked.kind !== vscode.QuickPickItemKind.Separator) {
        finish(picked);
      }
    });
    qp.onDidHide(() => finish(undefined));
    qp.show();
    void load();
  });
}

/** Branch picker: existing remote branches, the local branch, or a new branch name. */
export async function pickBranch(
  owner: string,
  repo: string,
  opts: { defaultBranch?: string; localBranch?: string; current?: string } = {}
): Promise<string | undefined> {
  let remote: string[] = [];
  try {
    remote = await listBranches(owner, repo);
  } catch {
    // fall through: still allow typing a branch name
  }

  type BranchItem = vscode.QuickPickItem & { branch?: string; create?: boolean };
  const items: BranchItem[] = [{ label: '$(add) Create new branch…', create: true }];
  const seen = new Set<string>();
  const add = (name: string, description: string): void => {
    if (!seen.has(name)) {
      seen.add(name);
      items.push({ label: name, description, branch: name });
    }
  };
  const ordered = [
    ...(opts.current ? [opts.current] : []),
    ...(opts.defaultBranch ? [opts.defaultBranch] : []),
    ...remote
  ];
  for (const b of ordered) {
    if (!remote.includes(b)) {
      continue;
    }
    const tags = [
      b === opts.current ? 'current target' : '',
      b === opts.defaultBranch ? 'default' : '',
      b === opts.localBranch ? 'your local branch' : ''
    ].filter(Boolean);
    add(b, tags.join(' · '));
  }
  if (opts.localBranch && !remote.includes(opts.localBranch)) {
    add(opts.localBranch, 'your local branch — will be created on GitHub');
  }
  if (remote.length === 0) {
    items.push({ label: '', kind: vscode.QuickPickItemKind.Separator });
    items.push({ label: 'This repository has no branches yet — pushing will create one.' });
  }

  const picked = await vscode.window.showQuickPick(items, {
    title: `Select branch — ${owner}/${repo}`,
    placeHolder: 'Choose the branch to push to',
    ignoreFocusOut: true
  });
  if (!picked) {
    return undefined;
  }
  if (picked.create) {
    const name = await vscode.window.showInputBox({
      title: 'New branch name',
      prompt: 'The branch is created on GitHub when you push to it.',
      value: '',
      ignoreFocusOut: true,
      validateInput: (v) => {
        const t = v.trim();
        if (!t) { return 'Branch name is required'; }
        if (!BRANCH_RX.test(t) || t.startsWith('-') || t.startsWith('/') || t.endsWith('/') || t.includes('..') || t.endsWith('.lock')) {
          return 'Use letters, numbers, ".", "_", "-" and "/" only (no "..", no leading "-" or "/")';
        }
        return undefined;
      }
    });
    return name?.trim() || undefined;
  }
  return picked.branch;
}

/** Create-repository wizard: owner, name, description, visibility, default branch name. */
export async function createRepositoryWizard(): Promise<{ repo: RepoInfo; branch: string } | undefined> {
  const owners = await listOwners();
  let owner = owners[0];
  if (owners.length > 1) {
    const pick = await vscode.window.showQuickPick(
      owners.map((o) => ({ label: o.login, description: o.isUser ? 'your account' : 'organization', o })),
      { title: 'Repository owner', ignoreFocusOut: true }
    );
    if (!pick) { return undefined; }
    owner = pick.o;
  }

  const name = await vscode.window.showInputBox({
    title: 'Repository name',
    ignoreFocusOut: true,
    validateInput: (v) => {
      const t = v.trim();
      if (!t) { return 'Name is required'; }
      if (!/^[A-Za-z0-9._-]+$/.test(t) || t.length > 100) { return 'Use letters, numbers, ".", "_" and "-" (max 100)'; }
      return undefined;
    }
  });
  if (!name) { return undefined; }

  const description = await vscode.window.showInputBox({
    title: 'Description (optional)',
    ignoreFocusOut: true
  });
  if (description === undefined) { return undefined; }

  const visibility = await vscode.window.showQuickPick(
    [
      { label: '$(lock) Private Repository', isPrivate: true },
      { label: '$(globe) Public Repository', isPrivate: false }
    ],
    { title: 'Repository visibility', ignoreFocusOut: true }
  );
  if (!visibility) { return undefined; }

  const branch = await vscode.window.showInputBox({
    title: 'Default branch name',
    value: 'main',
    ignoreFocusOut: true,
    validateInput: (v) => (BRANCH_RX.test(v.trim()) ? undefined : 'Invalid branch name')
  });
  if (!branch) { return undefined; }

  const repo = await createRepository({
    owner,
    name: name.trim(),
    isPrivate: visibility.isPrivate,
    description: description.trim()
  });
  return { repo, branch: branch.trim() };
}

/**
 * Works out where to push. Uses the remembered target when allowed; otherwise asks
 * (repository, then branch). With "repository selection" suppressed, uses 'origin' and the
 * default/current branch without asking.
 */
export async function resolveTarget(
  ctx: vscode.ExtensionContext,
  root: string,
  opts: { forcePick?: boolean; persist?: boolean } = {}
): Promise<Target | undefined> {
  const settings = getSettings();
  const saved = getSavedTarget(ctx, root);
  if (saved && settings.rememberRepository && !opts.forcePick) {
    return saved;
  }

  const origin = await getOriginSlug(root);
  const localBranch = await getCurrentBranch(root);
  const autoBranch = settings.defaultBranch || localBranch || 'main';

  let target: Target | undefined;

  if (!opts.forcePick && origin && isSuppressed('repositorySelection')) {
    target = { owner: origin.owner, repo: origin.name, branch: autoBranch };
  } else {
    const picked = await pickRepository(origin);
    if (!picked) {
      return undefined;
    }
    if (picked.action === 'create') {
      const created = await createRepositoryWizard();
      if (!created) {
        return undefined;
      }
      void vscode.window.showInformationMessage(`Created ${created.repo.fullName}.`);
      target = { owner: created.repo.owner, repo: created.repo.name, branch: created.branch };
    } else {
      let owner: string;
      let name: string;
      let defaultBranch: string | undefined;
      if (picked.action === 'origin') {
        if (!origin) {
          throw new GfmError("This project has no GitHub 'origin' remote. Pick or create a repository instead.");
        }
        owner = origin.owner;
        name = origin.name;
      } else if (picked.repo) {
        owner = picked.repo.owner;
        name = picked.repo.name;
        defaultBranch = picked.repo.defaultBranch;
      } else {
        return undefined;
      }
      if (picked.auto) {
        // "Don't ask again" button on the picker: use origin with the automatic branch.
        target = { owner, repo: name, branch: autoBranch };
      } else {
        if (!defaultBranch) {
          try {
            defaultBranch = (await getRepository(owner, name)).defaultBranch;
          } catch {
            defaultBranch = undefined;
          }
        }
        const branch = await pickBranch(owner, name, {
          defaultBranch,
          localBranch,
          current: saved && saved.owner === owner && saved.repo === name ? saved.branch : undefined
        });
        if (!branch) {
          return undefined;
        }
        target = { owner, repo: name, branch };
      }
    }
  }

  if (target && (opts.persist ?? settings.rememberRepository)) {
    await saveTarget(ctx, root, target);
  }
  return target;
}
