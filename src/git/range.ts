import type { GitRunner } from '@/git/runner';
import { cannotJudge, usageError } from '@/errors';

/** One commit range to judge: the changes of base..head as seen from ref. */
export interface Target {
  ref: string;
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
}

const ZERO = /^0+$/;

async function attempt(git: GitRunner, args: string[], failure: string): Promise<string> {
  try {
    return (await git.run(args)).trim();
  } catch {
    throw cannotJudge(failure);
  }
}

/** The remote tracking ref of the integration branch, for example origin/main. */
export async function targetRef(git: GitRunner, settings: RangeSettings): Promise<string> {
  const { remote, target } = settings;
  if (target) {
    const ref = `${remote}/${target}`;
    await attempt(
      git,
      ['rev-parse', '--verify', '--quiet', `refs/remotes/${ref}^{commit}`],
      `${ref} is not known locally; run: git fetch ${remote} ${target}`,
    );
    return ref;
  }
  return attempt(
    git,
    ['symbolic-ref', '--short', `refs/remotes/${remote}/HEAD`],
    `cannot tell the default branch of ${remote}; run: git remote set-head ${remote} --auto, or set target`,
  );
}

async function commitOf(git: GitRunner, rev: string): Promise<string> {
  return attempt(
    git,
    ['rev-parse', '--verify', '--quiet', `${rev}^{commit}`],
    `${rev} is not a commit in this repository`,
  );
}

async function mergeBase(git: GitRunner, a: string, b: string): Promise<string> {
  return attempt(git, ['merge-base', a, b], `${a} and ${b} have no common ancestor`);
}

/** The checked out branch against the merge base with the integration branch. */
export async function resolveBranch(git: GitRunner, settings: RangeSettings): Promise<Resolution> {
  const head = await commitOf(git, 'HEAD');
  const ref = await git.run(['rev-parse', '--abbrev-ref', 'HEAD']).then((s) => s.trim());
  const base = await mergeBase(git, head, await targetRef(git, settings));
  return { targets: [{ ref, base, head }], skipped: [] };
}

/** An explicit range, as a pipeline passes it; base is reduced to the merge base. */
export async function resolveCi(git: GitRunner, base?: string, head?: string): Promise<Resolution> {
  if (!base || !head) throw usageError('ci mode needs both --base and --head');
  const headSha = await commitOf(git, head);
  const baseSha = await mergeBase(git, await commitOf(git, base), headSha);
  return { targets: [{ ref: head, base: baseSha, head: headSha }], skipped: [] };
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
    } else if (ZERO.test(remoteSha)) {
      const base = await mergeBase(git, localSha, await targetRef(git, settings));
      resolution.targets.push({ ref, base, head: localSha });
    } else {
      await attempt(
        git,
        ['cat-file', '-e', `${remoteSha}^{commit}`],
        `${settings.remote}/${ref} is at ${remoteSha.slice(0, 12)}, which is not in this repository; run: git fetch ${settings.remote}`,
      );
      const base = await mergeBase(git, remoteSha, localSha);
      resolution.targets.push({ ref, base, head: localSha });
    }
  }
  return resolution;
}
