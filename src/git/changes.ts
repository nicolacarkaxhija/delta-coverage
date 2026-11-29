import type { GitRunner } from '@/git/runner';
import { parseLog, parseResolutions, type AddedLine, type FileDiff, type Hunk } from '@/git/diff';
import { createMoveCredit, type LineTexts } from '@/git/moves';

/** Changed lines per repository relative path, on the head side. */
export type ChangeSet = Map<string, AddedLine[]>;

export interface Changes {
  lines: ChangeSet;
  /** Files with changed lines that were not relevant. */
  skipped: string[];
}

export interface ChangeQuery {
  base: string;
  head: string;
  ignoreWhitespace: boolean;
  /** Only files for which this returns true are judged. */
  relevant: (path: string) => boolean;
}

/** How a commit's added lines count: all of them, only a merge's own resolutions, or none. */
type Charge = 'all' | 'resolutions' | 'none';

const DIFF_FLAGS = [
  '-p',
  '-U0',
  '-M',
  '--no-color',
  '--no-ext-diff',
  '--no-textconv',
  '--src-prefix=a/',
  '--dst-prefix=b/',
  '--format=commit %H %P',
];

const REVERTS = /This reverts commit ([0-9a-f]{7,64})/;

async function patchId(git: GitRunner, from: string, to: string): Promise<string> {
  const diff = await git.run(['diff', '--no-color', '--no-ext-diff', from, to]);
  return (await git.run(['patch-id', '--stable'], { input: diff })).split(' ')[0];
}

/** Own commits that say they revert a commit and undo exactly its change. */
async function verifiedReverts(git: GitRunner, range: string): Promise<Set<string>> {
  const log = await git.run(['log', '--first-parent', '--no-merges', '--format=%H %B%x00', range]);
  const reverts = new Set<string>();
  for (const entry of log.split('\0')) {
    const [sha, ...body] = entry.trim().split(' ');
    const reverted = REVERTS.exec(body.join(' '))?.[1];
    if (!reverted) continue;
    const ours = await patchId(git, `${sha}^`, sha);
    const inverse = await patchId(git, reverted, `${reverted}^`).catch(() => null);
    if (ours !== '' && ours === inverse) reverts.add(sha);
  }
  return reverts;
}

/** Moves tracked line numbers through a file's hunks; tracked lines inside a hunk are gone. */
function shift(tracked: LineTexts | undefined, hunks: Hunk[]): LineTexts {
  const next: LineTexts = new Map();
  for (const [line, text] of tracked ?? []) {
    let delta = 0;
    let removed = false;
    for (const h of hunks) {
      if (line < (h.oldCount === 0 ? h.oldStart + 1 : h.oldStart)) break;
      if (line < h.oldStart + h.oldCount) {
        removed = true;
        break;
      }
      delta += h.newCount - h.oldCount;
    }
    if (!removed) next.set(line + delta, text);
  }
  return next;
}

/** Runs of deleted lines that were old code, not lines own commits added before. */
function deletedOldRuns(tracked: LineTexts | undefined, hunks: Hunk[]): string[][] {
  const runs: string[][] = [];
  for (const h of hunks) {
    let run: string[] = [];
    h.removed.forEach((text, k) => {
      if (tracked?.has(h.oldStart + k)) {
        runs.push(run);
        run = [];
      } else {
        run.push(text);
      }
    });
    runs.push(run);
  }
  return runs;
}

/**
 * Lines of head that the own commits of base..head added or modified: the
 * commits on head's first parent line above base. Lines a merge brings in,
 * blocks moved from old code, verified reverts and, when asked, whitespace
 * only edits are not charged.
 */
export async function collectChanges(git: GitRunner, query: ChangeQuery): Promise<Changes> {
  const { base, head, ignoreWhitespace, relevant } = query;
  const range = `${base}..${head}`;
  const ws = ignoreWhitespace ? ['-w'] : [];
  const changes: Changes = { lines: new Map(), skipped: [] };
  if (base === head) return changes;

  const log = parseLog(
    await git.run([
      'log',
      '--first-parent',
      '--reverse',
      '--diff-merges=first-parent',
      ...DIFF_FLAGS,
      ...ws,
      range,
    ]),
  );
  const resolutions = log.some((c) => c.parents.length > 1)
    ? parseResolutions(
        await git.run(['log', '--first-parent', '--merges', '--cc', ...DIFF_FLAGS, ...ws, range]),
      )
    : new Map<string, Map<string, Set<number>>>();
  const reverts = await verifiedReverts(git, range);

  const normalize = ignoreWhitespace
    ? (text: string) => text.trim().replace(/\s+/g, ' ')
    : (text: string) => text;
  const credit = createMoveCredit(normalize);
  const state = new Map<string, LineTexts>();

  for (const commit of log) {
    const merge = commit.parents.length > 1;
    const charge: Charge = merge ? 'resolutions' : reverts.has(commit.sha) ? 'none' : 'all';
    const written = resolutions.get(commit.sha);
    const updates: Array<[string, LineTexts]> = [];
    for (const file of commit.files.filter((f: FileDiff) => f.oldPath !== undefined)) {
      const tracked = file.oldPath ? state.get(file.oldPath) : undefined;
      if (file.oldPath) state.delete(file.oldPath);
      if (!file.newPath) continue;
      const next = shift(tracked, file.hunks);
      const own = charge === 'resolutions' ? written?.get(file.newPath) : undefined;
      for (const h of file.hunks) {
        h.added.forEach((text, k) => {
          const line = h.newStart + k;
          if (charge === 'all' || own?.has(line)) next.set(line, text);
        });
      }
      if (charge === 'all') deletedOldRuns(tracked, file.hunks).forEach(credit.add);
      updates.push([file.newPath, next]);
    }
    for (const [path, next] of updates) if (next.size > 0) state.set(path, next);
  }

  credit.settle(state);
  for (const [path, lines] of [...state].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (lines.size === 0) continue;
    if (!relevant(path)) {
      changes.skipped.push(path);
      continue;
    }
    const added = [...lines].sort((a, b) => a[0] - b[0]).map(([line, text]) => ({ line, text }));
    changes.lines.set(path, added);
  }
  return changes;
}
