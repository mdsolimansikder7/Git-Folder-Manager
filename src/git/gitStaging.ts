import { runGit } from './gitService';
import { Change } from './gitStatus';

/** Every path a set of changes touches (including the old side of renames). */
export function pathsOf(changes: Change[]): string[] {
  const set = new Set<string>();
  for (const c of changes) {
    set.add(c.path);
    if (c.origPath) {
      set.add(c.origPath);
    }
  }
  return [...set];
}

/**
 * Stages exactly the selected changes (new files, edits, deletions, renames).
 * Nothing outside these paths is touched. The old side of a rename is already staged
 * as a deletion, and git rejects it as a pathspec for `add`, so only current paths are added;
 * the old path is still included when committing (see pathsOf).
 */
export async function stageChanges(root: string, changes: Change[]): Promise<void> {
  const paths = [...new Set(changes.map((c) => c.path))];
  await runGit(root, ['add', '-A', '--', ...paths]);
}
