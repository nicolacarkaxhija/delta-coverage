import { describe, expect, it } from 'vitest';
import { toRepoPath } from '@/report/paths';

describe('toRepoPath', () => {
  it('strips a repository root from absolute paths in POSIX, Windows and Git Bash spellings', () => {
    expect(toRepoPath('/work/repo/lib/a.js', { roots: ['/work/repo'], sourceRoot: '' })).toBe(
      'lib/a.js',
    );
    expect(toRepoPath('C:\\repo\\lib\\a.js', { roots: ['c:/repo'], sourceRoot: '' })).toBe(
      'lib/a.js',
    );
    expect(toRepoPath('c:\\repo\\lib\\a.js', { roots: ['C:\\repo\\'], sourceRoot: '' })).toBe(
      'lib/a.js',
    );
    expect(toRepoPath('/c/repo/lib/a.js', { roots: ['C:/repo'], sourceRoot: '' })).toBe('lib/a.js');
    expect(toRepoPath('C:/repo/lib/a.js', { roots: ['/c/repo'], sourceRoot: '' })).toBe('lib/a.js');
    expect(
      toRepoPath('/Work/Repo/lib/a.js', { roots: ['/other', '/work/repo'], sourceRoot: '' }),
    ).toBe('lib/a.js');
  });

  it('returns null for an absolute path outside every root', () => {
    expect(toRepoPath('/elsewhere/a.js', { roots: ['/work/repo'], sourceRoot: '' })).toBeNull();
    expect(
      toRepoPath('/work/repository/a.js', { roots: ['/work/repo'], sourceRoot: '' }),
    ).toBeNull();
  });

  it('joins a relative path to the source root and refuses one that leaves the repository', () => {
    expect(toRepoPath('lib\\a.js', { roots: [], sourceRoot: '' })).toBe('lib/a.js');
    expect(toRepoPath('./lib/a.js', { roots: [], sourceRoot: 'packages/core' })).toBe(
      'packages/core/lib/a.js',
    );
    expect(toRepoPath('../../../a.js', { roots: [], sourceRoot: 'packages/core' })).toBeNull();
    expect(toRepoPath('..', { roots: [], sourceRoot: '' })).toBeNull();
  });
});
