import { describe, expect, it } from 'vitest';
import { createGitRunner } from '@/git/runner';
import { makeRepo } from '../../support/repo';

describe('createGitRunner', () => {
  it('resolves with the output of git run in the directory', async () => {
    const repo = makeRepo();
    repo.write('a.txt', 'a\n');
    const sha = repo.commit('chore: a');
    expect((await createGitRunner(repo.dir).run(['rev-parse', 'HEAD'])).trim()).toBe(sha);
  });

  it('rejects with the first line git prints on failure', async () => {
    const repo = makeRepo();
    await expect(
      createGitRunner(repo.dir).run(['rev-parse', '--verify', 'missing']),
    ).rejects.toThrow('git rev-parse failed: fatal: Needed a single revision');
  });

  it('rejects when the binary cannot be started', async () => {
    await expect(
      createGitRunner(process.cwd(), 'no-such-git-binary').run(['status']),
    ).rejects.toThrow('cannot run no-such-git-binary');
  });
});
