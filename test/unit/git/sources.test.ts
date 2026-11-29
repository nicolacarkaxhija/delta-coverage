import { describe, expect, it } from 'vitest';
import { readSources } from '@/git/sources';
import { createGitRunner } from '@/git/runner';
import { makeRepo } from '../../support/repo';

describe('readSources', () => {
  it('reads several files at a commit in one call, multi byte text included, and leaves out missing ones', async () => {
    const repo = makeRepo();
    repo.write('a.js', 'préférence();\n');
    repo.write('dir/b c.js', 'b();\n');
    repo.write('d.js', '');
    repo.commit('chore: files');
    const git = createGitRunner(repo.dir);
    const sources = await readSources(git, 'HEAD', [
      'a.js',
      'dir',
      'gone.js',
      'dir/b c.js',
      'd.js',
    ]);
    expect([...sources]).toEqual([
      ['a.js', 'préférence();\n'],
      ['dir/b c.js', 'b();\n'],
      ['d.js', ''],
    ]);
    expect(await readSources(git, 'HEAD', [])).toEqual(new Map());
  });
});
