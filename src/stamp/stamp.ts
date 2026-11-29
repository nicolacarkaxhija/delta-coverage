import * as fs from 'fs';
import * as path from 'path';
import type { GitRunner } from '@/git/runner';
import { cannotJudge } from '@/errors';
import { sha256 } from '@/report/load';

export const STAMP_FILE = 'delta-stamp.json';

/** What a test run leaves next to its report so the check can trust it. */
export interface Stamp {
  schema: 1;
  head: string;
  clean: boolean;
  dirtyDiffSha256: string | null;
  /** Untracked files a test run could load; any of them makes the tree dirty. */
  untracked?: string[];
  reports: Array<{ path: string; sha256: string }>;
  testExitCode: number;
  complete: boolean;
}

export interface StampInput {
  repoRoot: string;
  /** Directory the stamp is written to: the directory of the report. */
  stampDir: string;
  reportFiles: string[];
  testExitCode: number;
  complete: boolean;
  /** True for an untracked file a test run could load. */
  loadable: (file: string) => boolean;
}

/** Splits `git status --porcelain -z` into changed tracked paths and untracked paths. */
export function parseStatus(status: string): { tracked: string[]; untracked: string[] } {
  const tracked: string[] = [];
  const untracked: string[] = [];
  const entries = status.split('\0').filter(Boolean);
  for (let i = 0; i < entries.length; i += 1) {
    const code = entries[i].slice(0, 2);
    const file = entries[i].slice(3);
    if (code === '??') untracked.push(file);
    else tracked.push(file);
    if (/[RC]/.test(code)) i += 1;
  }
  return { tracked, untracked };
}

function posixRelative(from: string, to: string): string {
  return path.relative(from, to).split(path.sep).join('/');
}

/** Builds a stamp for the current HEAD and working tree; git runs at the repository root. */
export async function createStamp(git: GitRunner, input: StampInput): Promise<Stamp> {
  const { repoRoot, stampDir, reportFiles, testExitCode, complete, loadable } = input;
  const head = (await git.run(['rev-parse', 'HEAD'])).trim();
  const dirRel = posixRelative(repoRoot, stampDir);
  const own =
    dirRel && !dirRel.startsWith('..')
      ? [dirRel]
      : [...reportFiles, path.join(stampDir, STAMP_FILE)].map((f) => posixRelative(repoRoot, f));
  const scope = ['--', '.', ...own.map((p) => `:(exclude)${p}`)];
  const status = await git.run(['status', '--porcelain', '-z', '--untracked-files=all', ...scope]);
  const changed = parseStatus(status);
  const untracked = changed.untracked.filter(loadable);
  const clean = changed.tracked.length === 0 && untracked.length === 0;
  const dirtyDiffSha256 = clean
    ? null
    : sha256(status + (await git.run(['diff', 'HEAD', '--binary', ...scope])));
  const reports = reportFiles.map((file) => ({
    path: posixRelative(stampDir, file),
    sha256: sha256(fs.readFileSync(file)),
  }));
  return { schema: 1, head, clean, dirtyDiffSha256, untracked, reports, testExitCode, complete };
}

/** Reads a stamp file; null when there is none. */
export function readStamp(file: string): Stamp | null {
  if (!fs.existsSync(file)) return null;
  let value: Partial<Stamp>;
  try {
    value = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<Stamp>;
  } catch {
    value = {};
  }
  const valid =
    value.schema === 1 &&
    typeof value.head === 'string' &&
    typeof value.clean === 'boolean' &&
    Array.isArray(value.reports) &&
    typeof value.testExitCode === 'number' &&
    typeof value.complete === 'boolean';
  if (!valid) throw cannotJudge(`the stamp ${file} is unreadable; run the tests again and stamp`);
  return value as Stamp;
}

export interface StampCheck {
  /** Refs and commits being judged; the stamp must name each commit. */
  heads: Array<{ ref: string; head: string }>;
  /** Report file name relative to the stamp directory. */
  report: string;
  reportSha256: string;
  /** What to run to produce a fresh report and stamp. */
  remedy: string;
}

/** Refuses, with one line naming the cause and the remedy, a stamp that does not vouch for this report and commit. */
export function verifyStamp(stamp: Stamp | null, check: StampCheck): void {
  const { remedy } = check;
  if (!stamp) throw cannotJudge(`no stamp next to the coverage report; ${remedy}`);
  const listed = stamp.reports.find((r) => r.path === check.report);
  if (!listed || listed.sha256 !== check.reportSha256) {
    throw cannotJudge(`the coverage report changed after it was stamped; ${remedy}`);
  }
  const other = check.heads.find((h) => h.head !== stamp.head);
  if (other) {
    throw cannotJudge(
      `the report was made at ${stamp.head.slice(0, 12)} but ${other.ref} is at ${other.head.slice(0, 12)}; check out ${other.ref}, then ${remedy}`,
    );
  }
  if (!stamp.clean) {
    const files = stamp.untracked ?? [];
    const named =
      files.length === 0
        ? ''
        : ` (untracked: ${files.slice(0, 5).join(', ')}${files.length > 5 ? ` and ${files.length - 5} more` : ''})`;
    throw cannotJudge(
      `the report was made with uncommitted changes${named}; commit or stash them, then ${remedy}`,
    );
  }
  if (stamp.testExitCode !== 0) {
    throw cannotJudge(
      `the test run that made the report failed with exit ${stamp.testExitCode}; fix it, then ${remedy}`,
    );
  }
  if (!stamp.complete)
    throw cannotJudge(`the test run that made the report was not marked complete; ${remedy}`);
}
