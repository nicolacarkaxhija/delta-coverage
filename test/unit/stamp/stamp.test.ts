import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import {
  createStamp,
  parseStatus,
  readStamp,
  verifyStamp,
  STAMP_FILE,
  type Stamp,
} from '@/stamp/stamp';
import { createGitRunner } from '@/git/runner';
import { sha256 } from '@/report/load';
import { makeRepo, tempDir } from '../../support/repo';

const HEAD = 'a'.repeat(40);
const GOOD: Stamp = {
  schema: 1,
  head: HEAD,
  clean: true,
  dirtyDiffSha256: null,
  reports: [{ path: 'lcov.info', sha256: 'h' }],
  testExitCode: 0,
  complete: true,
};
const CHECK = {
  heads: [{ ref: 'feature/x', head: HEAD }],
  report: 'lcov.info',
  reportSha256: 'h',
  remedy: 'run the tests',
};

describe('createStamp', () => {
  it('records head, a clean tree and the report hashes, ignoring the report directory', async () => {
    const repo = makeRepo();
    repo.write('a.txt', 'a\n');
    const head = repo.commit('chore: a');
    repo.write('coverage/lcov.info', 'SF:a\nend_of_record\n');
    const stamp = await createStamp(createGitRunner(repo.dir), {
      repoRoot: repo.dir,
      stampDir: path.join(repo.dir, 'coverage'),
      reportFiles: [path.join(repo.dir, 'coverage', 'lcov.info')],
      testExitCode: 0,
      complete: true,
      loadable: () => true,
    });
    expect(stamp).toEqual({
      schema: 1,
      head,
      clean: true,
      dirtyDiffSha256: null,
      untracked: [],
      reports: [{ path: 'lcov.info', sha256: sha256('SF:a\nend_of_record\n') }],
      testExitCode: 0,
      complete: true,
    });
  });

  it('records a dirty tree with a hash of its changes; a report at the root excludes only itself', async () => {
    const repo = makeRepo();
    repo.write('a.txt', 'a\n');
    repo.commit('chore: a');
    repo.write('lcov.info', 'SF:a\nend_of_record\n');
    const input = {
      repoRoot: repo.dir,
      stampDir: repo.dir,
      reportFiles: [path.join(repo.dir, 'lcov.info')],
      testExitCode: 1,
      complete: false,
      loadable: (file: string) => file.endsWith('.js'),
    };
    repo.write('scratch/notes.txt', 'n\n');
    expect((await createStamp(createGitRunner(repo.dir), input)).clean).toBe(true);
    repo.write('scratch/extra.js', 'x\n');
    expect(await createStamp(createGitRunner(repo.dir), input)).toMatchObject({
      clean: false,
      untracked: ['scratch/extra.js'],
    });
    repo.write('a.txt', 'b\n');
    const dirty = await createStamp(createGitRunner(repo.dir), input);
    expect([dirty.clean, dirty.dirtyDiffSha256]).toEqual([
      false,
      expect.stringMatching(/^[0-9a-f]{64}$/),
    ]);
  });
});

describe('parseStatus', () => {
  it('splits changed tracked paths from untracked ones and skips the source of a rename', () => {
    expect(parseStatus(' M a.js\0R  new.js\0old.js\0?? b.js\0A  c.js\0')).toEqual({
      tracked: ['a.js', 'new.js', 'c.js'],
      untracked: ['b.js'],
    });
  });
});

describe('readStamp', () => {
  it('returns null without a stamp and the stamp when it is well formed', () => {
    const dir = tempDir();
    const file = path.join(dir, STAMP_FILE);
    expect(readStamp(file)).toBeNull();
    fs.writeFileSync(file, JSON.stringify(GOOD));
    expect(readStamp(file)).toEqual(GOOD);
  });

  it('refuses a stamp that is not JSON or misses a field', () => {
    const dir = tempDir();
    const file = path.join(dir, STAMP_FILE);
    fs.writeFileSync(file, '{');
    expect(() => readStamp(file)).toThrow(
      `the stamp ${file} is unreadable; run the tests again and stamp`,
    );
    for (const key of Object.keys(GOOD).filter((k) => k !== 'dirtyDiffSha256')) {
      fs.writeFileSync(file, JSON.stringify({ ...GOOD, [key]: undefined }));
      expect(() => readStamp(file)).toThrow('is unreadable');
    }
  });
});

describe('verifyStamp', () => {
  it('accepts a stamp that vouches for this report and commit', () => {
    expect(() => verifyStamp(GOOD, CHECK)).not.toThrow();
  });

  it('refuses each untrustworthy case with its own line and the remedy', () => {
    const cases: Array<[Stamp | null, string]> = [
      [null, 'no stamp next to the coverage report; run the tests'],
      [{ ...GOOD, reports: [] }, 'the coverage report changed after it was stamped; run the tests'],
      [
        { ...GOOD, reports: [{ path: 'lcov.info', sha256: 'other' }] },
        'changed after it was stamped',
      ],
      [
        { ...GOOD, head: 'b'.repeat(40) },
        `the report was made at bbbbbbbbbbbb but feature/x is at aaaaaaaaaaaa; check out feature/x, then run the tests`,
      ],
      [
        { ...GOOD, clean: false },
        'the report was made with uncommitted changes; commit or stash them, then run the tests',
      ],
      [
        { ...GOOD, clean: false, untracked: ['a.js'] },
        'the report was made with uncommitted changes (untracked: a.js); commit or stash them',
      ],
      [
        { ...GOOD, clean: false, untracked: ['1', '2', '3', '4', '5', '6'] },
        '(untracked: 1, 2, 3, 4, 5 and 1 more)',
      ],
      [
        { ...GOOD, testExitCode: 1 },
        'the test run that made the report failed with exit 1; fix it, then run the tests',
      ],
      [
        { ...GOOD, complete: false },
        'the test run that made the report was not marked complete; run the tests',
      ],
    ];
    for (const [stamp, message] of cases) expect(() => verifyStamp(stamp, CHECK)).toThrow(message);
  });
});
