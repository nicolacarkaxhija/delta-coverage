import micromatch from 'micromatch';
import type { GitRunner } from '@/git/runner';
import { cannotJudge, usageError } from '@/errors';

/** One commit range to judge: the own commits of base..head, as seen from ref. */
export interface Target {
  ref: string;
  /** The first commit below the own commits on head's first parent line. */
  base: string;
  head: string;
}

export interface SkippedRef {
  ref: string;
  reason: string;
}

export interface Resolution {
  targets: Target[];
  skipped: SkippedRef[];
}

export interface RangeSettings {
  remote: string;
  /** Integration branch on the remote; the remote's HEAD branch when absent. */
  target?: string;
  /** Further integration lines on the remote, as branch name patterns. */
  targets?: string[];
}

const ZERO = /^0+$/;

async function attempt(git: GitRunner, args: string[], failure: string): Promise<string> {
  try {
    return (await git.run(args)).trim();
  } catch {
    throw cannotJudge(failure);
  }
}

async function patternRefs(
  git: GitRunner,
  remote: string,
  patterns: string[],
  branch: string,
): Promise<string[]> {
  if (patterns.length === 0) return [];
  const prefix = `refs/remotes/${remote}/`;
  const out = await git.run(['for-each-ref', '--format=%(refname)', prefix]);
  return out
    .split('\n')
    .map((ref) => ref.slice(prefix.length))
    .filter((name) => name && name !== 'HEAD' && name !== branch)
    .filter((name) => micromatch.isMatch(name, patterns))
    .map((name) => `${remote}/${name}`);
}

/**
 * The remote tracking refs of the integration lines: the target (or the
 * remote's HEAD branch) plus every remote branch matching the target patterns,
 * except the branch being judged.
 */
export async function lineRefs(
  git: GitRunner,
  settings: RangeSettings,
  branch: string,
): Promise<string[]> {
  const { remote, target } = settings;
  const matched = await patternRefs(git, remote, settings.targets ?? [], branch);
  let main: string | null = null;
  if (target) {
    main = `${remote}/${target}`;
    await attempt(
      git,
      ['rev-parse', '--verify', '--quiet', `refs/remotes/${main}^{commit}`],
      `${main} is not known locally; run: git fetch ${remote} ${target}`,
    );
  } else {
    main = await git
      .run(['symbolic-ref', '--short', `refs/remotes/${remote}/HEAD`])
      .then((s) => s.trim())
      .catch(() => null);
    if (!main && matched.length === 0) {
      throw cannotJudge(
        `cannot tell the default branch of ${remote}; run: git remote set-head ${remote} --auto, or set target`,
      );
    }
  }
  return [...new Set([...(main ? [main] : []), ...matched])];
}

async function commitOf(git: GitRunner, rev: string): Promise<string> {
  return attempt(
    git,
    ['rev-parse', '--verify', '--quiet', `${rev}^{commit}`],
    `${rev} is not a commit in this repository`,
  );
}

/**
 * The first commit on head's first parent line that is reachable from any of
 * the excluded revisions: everything above it is the pusher's own work.
 */
export async function boundary(git: GitRunner, head: string, exclude: string[]): Promise<string> {
  const own = (await git.run(['rev-list', '--first-parent', head, '--not', ...exclude]))
    .split('\n')
    .filter(Boolean);
  if (own.length === 0) return head;
  return attempt(
    git,
    ['rev-parse', '--verify', '--quiet', `${own[own.length - 1]}^1`],
    `${head} and ${exclude.join(', ')} have no common ancestor`,
  );
}

/** The checked out branch against the integration line it forked from most recently. */
export async function resolveBranch(git: GitRunner, settings: RangeSettings): Promise<Resolution> {
  const head = await commitOf(git, 'HEAD');
  const ref = await git.run(['rev-parse', '--abbrev-ref', 'HEAD']).then((s) => s.trim());
  const base = await boundary(git, head, await lineRefs(git, settings, ref));
  return { targets: [{ ref, base, head }], skipped: [] };
}

/** An explicit range, as a pipeline passes it. */
export async function resolveCi(git: GitRunner, base?: string, head?: string): Promise<Resolution> {
  if (!base || !head) throw usageError('ci mode needs both --base and --head');
  const headSha = await commitOf(git, head);
  const baseSha = await boundary(git, headSha, [await commitOf(git, base)]);
  return { targets: [{ ref: head, base: baseSha, head: headSha }], skipped: [] };
}

async function isAncestor(git: GitRunner, a: string, b: string): Promise<boolean> {
  return git.run(['merge-base', '--is-ancestor', a, b]).then(
    () => true,
    () => false,
  );
}

async function existingBranchExclusions(
  git: GitRunner,
  settings: RangeSettings,
  ref: string,
  localSha: string,
  remoteSha: string,
): Promise<string[]> {
  await attempt(
    git,
    ['cat-file', '-e', `${remoteSha}^{commit}`],
    `${settings.remote}/${ref} is at ${remoteSha.slice(0, 12)}, which is not in this repository; run: git fetch ${settings.remote}`,
  );
  try {
    return [remoteSha, ...(await lineRefs(git, settings, ref))];
  } catch (error) {
    // A fast forward needs no integration line; a rewritten branch does.
    if (await isAncestor(git, remoteSha, localSha)) return [remoteSha];
    throw error;
  }
}

/** Each ref git hands a pre-push hook on standard input, judged on its own. */
export async function resolvePrePush(
  git: GitRunner,
  input: string,
  settings: RangeSettings,
): Promise<Resolution> {
  const resolution: Resolution = { targets: [], skipped: [] };
  for (const line of input.split(/\r?\n/).filter((l) => l.trim() !== '')) {
    const fields = line.trim().split(/\s+/);
    if (fields.length !== 4) throw cannotJudge(`unexpected pre-push input line: ${line}`);
    const [, localSha, remoteRef, remoteSha] = fields;
    const ref = remoteRef.replace(/^refs\/heads\//, '');
    if (ZERO.test(localSha)) {
      resolution.skipped.push({ ref, reason: 'deleted' });
    } else if (!remoteRef.startsWith('refs/heads/')) {
      resolution.skipped.push({
        ref,
        reason: remoteRef.startsWith('refs/tags/') ? 'tag' : 'not a branch',
      });
    } else {
      const exclude = ZERO.test(remoteSha)
        ? await lineRefs(git, settings, ref)
        : await existingBranchExclusions(git, settings, ref, localSha, remoteSha);
      resolution.targets.push({
        ref,
        base: await boundary(git, localSha, exclude),
        head: localSha,
      });
    }
  }
  return resolution;
}
