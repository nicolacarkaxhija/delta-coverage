import { describe, expect, it } from 'vitest';
import { boundary, lineRefs, resolveBranch, resolveCi, resolvePrePush } from '@/git/range';
import { createGitRunner, type GitRunner } from '@/git/runner';
import { makeRepo, publishMain, type Repo } from '../../support/repo';

const ZERO = '0'.repeat(40);

let repo: Repo;
let git: GitRunner;

/** main published with one commit, develop and release/1 published from it, feature/x checked out with one commit. */
function setup(): void {
  repo = makeRepo();
  repo.write('a.txt', 'a\n');
  repo.commit('chore: start');
  publishMain(repo);
  for (const name of ['develop', 'release/1', 'feature/x']) repo.git('branch', name);
  repo.git('push', '-q', 'origin', 'develop', 'release/1', 'feature/x');
  repo.git('checkout', '-q', 'feature/x');
  repo.write('a.txt', 'a\nb\n');
  repo.commit('feat: b');
  git = createGitRunner(repo.dir);
}

describe('lineRefs', () => {
  it('lists the target, then the remote branches matching the patterns except the judged branch and HEAD', async () => {
    setup();
    expect(
      await lineRefs(
        git,
        { remote: 'origin', target: 'develop', targets: ['release/*', 'feature/*', '*'] },
        'feature/x',
      ),
    ).toEqual(['origin/develop', 'origin/main', 'origin/release/1']);
  });

  it('says what to fetch when the configured branch is unknown', async () => {
    setup();
    await expect(lineRefs(git, { remote: 'origin', target: 'trunk' }, 'x')).rejects.toThrow(
      'origin/trunk is not known locally; run: git fetch origin trunk',
    );
  });

  it("falls back to the remote's HEAD branch, and without it to the patterns alone", async () => {
    setup();
    expect(await lineRefs(git, { remote: 'origin' }, 'x')).toEqual(['origin/main']);
    repo.git('remote', 'set-head', 'origin', '--delete');
    expect(await lineRefs(git, { remote: 'origin', targets: ['develop'] }, 'x')).toEqual([
      'origin/develop',
    ]);
    await expect(lineRefs(git, { remote: 'origin', targets: ['none'] }, 'x')).rejects.toThrow(
      'run: git remote set-head origin --auto, or set target',
    );
  });
});

describe('boundary', () => {
  it('is the first commit below the own commits, or head itself when there are none', async () => {
    setup();
    const start = repo.git('rev-parse', 'main');
    expect(await boundary(git, 'HEAD', ['origin/main'])).toBe(start);
    expect(await boundary(git, start, ['origin/main'])).toBe(start);
  });

  it('refuses unrelated histories', async () => {
    setup();
    repo.git('checkout', '-q', '--orphan', 'other');
    repo.commit('chore: unrelated');
    await expect(boundary(git, 'HEAD', ['origin/main'])).rejects.toThrow(
      'HEAD and origin/main have no common ancestor',
    );
  });
});

describe('resolveBranch', () => {
  it('judges HEAD from the line it forked from', async () => {
    setup();
    expect(await resolveBranch(git, { remote: 'origin' })).toEqual({
      targets: [
        {
          ref: 'feature/x',
          base: repo.git('rev-parse', 'main'),
          head: repo.git('rev-parse', 'HEAD'),
        },
      ],
      skipped: [],
    });
  });
});

describe('resolveCi', () => {
  it('needs both ends of the range', async () => {
    await expect(resolveCi(git, 'main')).rejects.toThrow('ci mode needs both --base and --head');
    await expect(resolveCi(git, undefined, 'HEAD')).rejects.toThrow(
      'ci mode needs both --base and --head',
    );
  });

  it('judges head from the first commit reachable from base, and refuses a revision that is not a commit', async () => {
    setup();
    expect(await resolveCi(git, 'main', 'HEAD')).toEqual({
      targets: [
        { ref: 'HEAD', base: repo.git('rev-parse', 'main'), head: repo.git('rev-parse', 'HEAD') },
      ],
      skipped: [],
    });
    await expect(resolveCi(git, 'main', 'nope')).rejects.toThrow(
      'nope is not a commit in this repository',
    );
  });
});

describe('resolvePrePush', () => {
  it('judges each pushed branch on its own and skips deletes, tags and other refs', async () => {
    setup();
    const local = repo.git('rev-parse', 'HEAD');
    const start = repo.git('rev-parse', 'main');
    const input = [
      `refs/heads/feature/x ${local} refs/heads/feature/x ${start}`,
      `refs/heads/feature/y ${local} refs/heads/feature/y ${ZERO}`,
      `(delete) ${ZERO} refs/heads/gone ${start}`,
      `refs/tags/v1 ${local} refs/tags/v1 ${ZERO}`,
      `HEAD ${local} refs/notes/commits ${ZERO}`,
      '',
    ].join('\r\n');
    expect(await resolvePrePush(git, input, { remote: 'origin' })).toEqual({
      targets: [
        { ref: 'feature/x', base: start, head: local },
        { ref: 'feature/y', base: start, head: local },
      ],
      skipped: [
        { ref: 'gone', reason: 'deleted' },
        { ref: 'refs/tags/v1', reason: 'tag' },
        { ref: 'refs/notes/commits', reason: 'not a branch' },
      ],
    });
  });

  it('needs no integration line for a fast forward, and refuses a rewritten branch without one', async () => {
    setup();
    repo.git('remote', 'set-head', 'origin', '--delete');
    const start = repo.git('rev-parse', 'main');
    const local = repo.git('rev-parse', 'HEAD');
    const forward = `refs/heads/feature/x ${local} refs/heads/feature/x ${start}\n`;
    expect((await resolvePrePush(git, forward, { remote: 'origin' })).targets).toEqual([
      { ref: 'feature/x', base: start, head: local },
    ]);
    repo.git('commit', '-q', '--amend', '-m', 'feat: b, amended');
    const rewritten = `refs/heads/feature/x ${repo.git('rev-parse', 'HEAD')} refs/heads/feature/x ${local}\n`;
    await expect(resolvePrePush(git, rewritten, { remote: 'origin' })).rejects.toThrow(
      'cannot tell the default branch of origin',
    );
  });

  it('refuses a malformed line and a remote commit that is not local', async () => {
    setup();
    await expect(resolvePrePush(git, 'refs/heads/x abc', { remote: 'origin' })).rejects.toThrow(
      'unexpected pre-push input line: refs/heads/x abc',
    );
    const missing = 'a'.repeat(40);
    await expect(
      resolvePrePush(git, `refs/heads/x ${missing} refs/heads/x ${missing}`, { remote: 'origin' }),
    ).rejects.toThrow(
      `origin/x is at ${missing.slice(0, 12)}, which is not in this repository; run: git fetch origin`,
    );
  });
});
