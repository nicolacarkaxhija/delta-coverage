import { describe, expect, it } from 'vitest';
import { resolveBranch, resolveCi, resolvePrePush, targetRef } from '@/git/range';
import { fakeGit } from '../../support/fake-git';

const ZERO = '0'.repeat(40);
const LOCAL = '1'.repeat(40);
const REMOTE = '2'.repeat(40);
const BASE = '3'.repeat(40);
const settings = { remote: 'origin' };

describe('targetRef', () => {
  it('uses the configured branch when the remote tracking ref exists', async () => {
    const git = fakeGit({
      'rev-parse --verify --quiet refs/remotes/origin/develop^{commit}': BASE,
    });
    expect(await targetRef(git, { remote: 'origin', target: 'develop' })).toBe('origin/develop');
  });

  it('says what to fetch when the configured branch is unknown', async () => {
    await expect(targetRef(fakeGit({}), { remote: 'origin', target: 'develop' })).rejects.toThrow(
      'origin/develop is not known locally; run: git fetch origin develop',
    );
  });

  it("falls back to the remote's HEAD branch, and says how to set it when absent", async () => {
    const git = fakeGit({ 'symbolic-ref --short refs/remotes/origin/HEAD': 'origin/trunk\n' });
    expect(await targetRef(git, settings)).toBe('origin/trunk');
    await expect(targetRef(fakeGit({}), settings)).rejects.toThrow(
      'run: git remote set-head origin --auto, or set target',
    );
  });
});

describe('resolveBranch', () => {
  it('judges HEAD from its merge base with the integration branch', async () => {
    const git = fakeGit({
      'rev-parse --verify --quiet HEAD^{commit}': LOCAL,
      'rev-parse --abbrev-ref HEAD': 'feature/x\n',
      'symbolic-ref --short refs/remotes/origin/HEAD': 'origin/main',
      [`merge-base ${LOCAL} origin/main`]: `${BASE}\n`,
    });
    expect(await resolveBranch(git, settings)).toEqual({
      targets: [{ ref: 'feature/x', base: BASE, head: LOCAL }],
      skipped: [],
    });
  });

  it('refuses unrelated histories', async () => {
    const git = fakeGit({
      'rev-parse --verify --quiet HEAD^{commit}': LOCAL,
      'rev-parse --abbrev-ref HEAD': 'feature/x',
      'symbolic-ref --short refs/remotes/origin/HEAD': 'origin/main',
    });
    await expect(resolveBranch(git, settings)).rejects.toThrow(
      `${LOCAL} and origin/main have no common ancestor`,
    );
  });
});

describe('resolveCi', () => {
  it('needs both ends of the range', async () => {
    await expect(resolveCi(fakeGit({}), 'main')).rejects.toThrow(
      'ci mode needs both --base and --head',
    );
    await expect(resolveCi(fakeGit({}), undefined, 'HEAD')).rejects.toThrow(
      'ci mode needs both --base and --head',
    );
  });

  it('reduces the base to the merge base with head', async () => {
    const git = fakeGit({
      'rev-parse --verify --quiet HEAD^{commit}': LOCAL,
      'rev-parse --verify --quiet main^{commit}': REMOTE,
      [`merge-base ${REMOTE} ${LOCAL}`]: BASE,
    });
    expect(await resolveCi(git, 'main', 'HEAD')).toEqual({
      targets: [{ ref: 'HEAD', base: BASE, head: LOCAL }],
      skipped: [],
    });
  });

  it('refuses a revision that is not a commit', async () => {
    await expect(resolveCi(fakeGit({}), 'main', 'nope')).rejects.toThrow(
      'nope is not a commit in this repository',
    );
  });
});

describe('resolvePrePush', () => {
  it('judges each pushed branch on its own and skips deletes, tags and other refs', async () => {
    const git = fakeGit({
      'symbolic-ref --short refs/remotes/origin/HEAD': 'origin/main',
      [`merge-base ${LOCAL} origin/main`]: BASE,
      [`cat-file -e ${REMOTE}^{commit}`]: '',
      [`merge-base ${REMOTE} ${LOCAL}`]: REMOTE,
    });
    const input = [
      `refs/heads/new ${LOCAL} refs/heads/new ${ZERO}`,
      `refs/heads/old ${LOCAL} refs/heads/old ${REMOTE}`,
      `(delete) ${ZERO} refs/heads/gone ${REMOTE}`,
      `refs/tags/v1 ${LOCAL} refs/tags/v1 ${ZERO}`,
      `HEAD ${LOCAL} refs/notes/commits ${ZERO}`,
      '',
    ].join('\r\n');
    expect(await resolvePrePush(git, input, settings)).toEqual({
      targets: [
        { ref: 'new', base: BASE, head: LOCAL },
        { ref: 'old', base: REMOTE, head: LOCAL },
      ],
      skipped: [
        { ref: 'gone', reason: 'deleted' },
        { ref: 'refs/tags/v1', reason: 'tag' },
        { ref: 'refs/notes/commits', reason: 'not a branch' },
      ],
    });
  });

  it('judges nothing when nothing is pushed', async () => {
    expect(await resolvePrePush(fakeGit({}), '\n', settings)).toEqual({ targets: [], skipped: [] });
  });

  it('refuses a malformed line and a remote commit that is not local', async () => {
    await expect(resolvePrePush(fakeGit({}), 'refs/heads/x abc', settings)).rejects.toThrow(
      'unexpected pre-push input line: refs/heads/x abc',
    );
    await expect(
      resolvePrePush(fakeGit({}), `refs/heads/x ${LOCAL} refs/heads/x ${REMOTE}`, settings),
    ).rejects.toThrow(
      `origin/x is at ${REMOTE.slice(0, 12)}, which is not in this repository; run: git fetch origin`,
    );
  });
});
