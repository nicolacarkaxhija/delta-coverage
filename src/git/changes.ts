import type { GitRunner } from '@/git/runner';
import { parseAddedLines, type AddedLine } from '@/git/diff';
import { parseBlame, toRanges } from '@/git/blame';

/** Changed lines per repository relative path, on the head side. */
export type ChangeSet = Map<string, AddedLine[]>;

export interface Changes {
  lines: ChangeSet;
  /** Files with added lines that were not relevant, so not traced. */
  skipped: string[];
}

export interface ChangeQuery {
  base: string;
  head: string;
  ignoreWhitespace: boolean;
  /** Only files for which this returns true are traced back to their commits. */
  relevant: (path: string) => boolean;
}

const PARALLEL_BLAMES = 8;

/** Commits on the first parent chain from head back to base: the pusher's own commits. */
export async function ownCommits(git: GitRunner, base: string, head: string): Promise<Set<string>> {
  const out = await git.run(['rev-list', '--first-parent', `${base}..${head}`]);
  return new Set(out.split('\n').filter(Boolean));
}

async function inBatches<T>(items: T[], size: number, work: (item: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += size) {
    await Promise.all(items.slice(i, i + size).map(work));
  }
}

/**
 * Lines of head that the own commits of base..head added or modified.
 * Lines that arrive through a merged branch, moved lines and, when asked,
 * whitespace only edits are traced to an older or foreign commit and dropped.
 */
export async function collectChanges(git: GitRunner, query: ChangeQuery): Promise<Changes> {
  const { base, head, ignoreWhitespace, relevant } = query;
  const changes: Changes = { lines: new Map(), skipped: [] };
  const own = await ownCommits(git, base, head);
  if (own.size === 0) return changes;

  const ws = ignoreWhitespace ? ['-w'] : [];
  const diff = await git.run([
    'diff',
    '-U0',
    '-M',
    '--no-color',
    '--no-ext-diff',
    '--no-textconv',
    '--src-prefix=a/',
    '--dst-prefix=b/',
    ...ws,
    base,
    head,
  ]);
  const added = parseAddedLines(diff);
  const candidates = added.filter((file) => relevant(file.path));
  changes.skipped = added.filter((file) => !relevant(file.path)).map((file) => file.path);

  await inBatches(candidates, PARALLEL_BLAMES, async (file) => {
    const ranges = toRanges(file.lines.map((l) => l.line)).flatMap(([a, b]) => ['-L', `${a},${b}`]);
    const porcelain = await git.run([
      'blame',
      '--porcelain',
      ...ws,
      '-M',
      '-C',
      ...ranges,
      `${base}..${head}`,
      '--',
      file.path,
    ]);
    const origin = parseBlame(porcelain);
    const kept = file.lines.filter((l) => own.has(origin.get(l.line) as string));
    if (kept.length > 0) changes.lines.set(file.path, kept);
  });
  return changes;
}
