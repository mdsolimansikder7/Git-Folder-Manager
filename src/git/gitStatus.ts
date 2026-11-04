import { runGit } from './gitService';

export type ChangeKind = 'Added' | 'Modified' | 'Deleted' | 'Renamed' | 'Untracked' | 'Conflict';

export interface Change {
  /** Repo-relative, forward-slash path. */
  path: string;
  /** For renames: the previous path. */
  origPath?: string;
  kind: ChangeKind;
  staged: boolean;
  unstaged: boolean;
}

export interface LineStats {
  added: number;
  removed: number;
}

function classify(x: string, y: string): ChangeKind {
  if (x === '?' && y === '?') {
    return 'Untracked';
  }
  if (x === 'U' || y === 'U' || (x === 'A' && y === 'A') || (x === 'D' && y === 'D')) {
    return 'Conflict';
  }
  if (x === 'R' || x === 'C' || y === 'R' || y === 'C') {
    return 'Renamed';
  }
  if (x === 'D' || y === 'D') {
    return 'Deleted';
  }
  if (x === 'A' || y === 'A') {
    return 'Added';
  }
  return 'Modified';
}

/** Changes inside the given repo-relative paths. Ignored files are never listed. */
export async function getChanges(root: string, relPaths: string[]): Promise<Change[]> {
  const out = await runGit(root, [
    'status',
    '--porcelain=v1',
    '-z',
    '--untracked-files=all',
    '--',
    ...relPaths
  ]);
  const tokens = out.split('\0');
  const changes: Change[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const entry = tokens[i];
    if (entry.length < 4) {
      continue;
    }
    const x = entry[0];
    const y = entry[1];
    const filePath = entry.slice(3);
    let origPath: string | undefined;
    if (x === 'R' || x === 'C' || y === 'R' || y === 'C') {
      origPath = tokens[++i];
    }
    const kind = classify(x, y);
    changes.push({
      path: filePath,
      origPath,
      kind,
      staged: kind !== 'Untracked' && x !== ' ',
      unstaged: kind === 'Untracked' || y !== ' '
    });
  }
  return changes.sort((a, b) => a.path.localeCompare(b.path));
}

/** Added/removed line counts against HEAD (empty when there is no HEAD yet). */
export async function getLineStats(root: string, relPaths: string[]): Promise<Map<string, LineStats>> {
  const stats = new Map<string, LineStats>();
  try {
    const out = await runGit(root, ['diff', '--numstat', '--no-renames', '-z', 'HEAD', '--', ...relPaths]);
    for (const row of out.split('\0')) {
      const m = /^(\d+|-)\t(\d+|-)\t(.+)$/.exec(row);
      if (m) {
        stats.set(m[3], {
          added: m[1] === '-' ? 0 : parseInt(m[1], 10),
          removed: m[2] === '-' ? 0 : parseInt(m[2], 10)
        });
      }
    }
  } catch {
    // No commits yet or unreadable diff: stats are optional.
  }
  return stats;
}

export function kindLetter(kind: ChangeKind): string {
  switch (kind) {
    case 'Added': return 'A';
    case 'Modified': return 'M';
    case 'Deleted': return 'D';
    case 'Renamed': return 'R';
    case 'Untracked': return 'U';
    case 'Conflict': return '!';
  }
}
