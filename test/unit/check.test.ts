import * as path from 'path';
import { describe, expect, it } from 'vitest';
import { runDeltaCheck, writeStamp, EXIT } from '@/index';
import { makeRepo, publishMain, tempDir, type Repo } from '../support/repo';

// A repository whose branch adds two lines to pkg/lib/a.js; the hand written lcov covers line 2 only.
function repoWithChange(lcovDir = 'pkg/coverage', sf = 'lib/a.js'): Repo {
  const repo = makeRepo();
  repo.write('pkg/lib/a.js', 'one();\n');
  repo.commit('chore: base');
  publishMain(repo);
  repo.git('checkout', '-q', '-b', 'feature/a');
  repo.write('pkg/lib/a.js', 'one();\ntwo();\nthree();\n');
  repo.commit('feat: two and three');
  repo.write('.gitignore', 'coverage/\n');
  repo.write(`${lcovDir}/lcov.info`, `SF:${sf}\nDA:1,1\nDA:2,1\nDA:3,0\nend_of_record\n`);
  repo.commit('chore: ignore coverage');
  return repo;
}

describe('runDeltaCheck', () => {
  it('reads relative report paths from the directory that holds the coverage directory', async () => {
    const repo = repoWithChange();
    const result = await runDeltaCheck({
      cwd: repo.dir,
      coverageDir: 'pkg/coverage',
      stamp: 'ignore',
    });
    expect(result).toMatchObject({ status: 'fail', exitCode: EXIT.coverageMissing });
    expect(result.targets[0].files).toMatchObject([{ path: 'pkg/lib/a.js', uncoveredLines: [3] }]);
    expect(result.targets[0].reproduce).toMatch(/--coverage-dir pkg\/coverage --stamp ignore$/);
  });

  it('reads relative report paths from an explicit source root', async () => {
    const repo = repoWithChange('out', 'lib/a.js');
    const result = await runDeltaCheck({
      cwd: repo.dir,
      report: 'out/lcov.info',
      sourceRoot: 'pkg',
      stamp: 'ignore',
    });
    expect(result.targets[0].lines).toEqual({ covered: 1, total: 2 });
  });

  it('refuses a source root that does not exist with a usage error', async () => {
    const repo = repoWithChange();
    const result = await runDeltaCheck({
      cwd: repo.dir,
      coverageDir: 'pkg/coverage',
      sourceRoot: 'nope',
      stamp: 'ignore',
    });
    expect(result).toMatchObject({
      status: 'usage-error',
      exitCode: EXIT.usage,
      message: 'sourceRoot nope does not exist',
    });
  });

  it('takes pre-push input as a string and verifies an optional stamp when one exists', async () => {
    const repo = repoWithChange();
    const head = repo.git('rev-parse', 'HEAD');
    const prePushInput = `refs/heads/feature/a ${head} refs/heads/feature/a ${'0'.repeat(40)}\n`;
    const options = {
      cwd: repo.dir,
      mode: 'pre-push' as const,
      coverageDir: 'pkg/coverage',
      prePushInput,
      stamp: 'optional' as const,
    };
    expect((await runDeltaCheck(options)).exitCode).toBe(EXIT.coverageMissing);
    await writeStamp({ cwd: repo.dir, coverageDir: 'pkg/coverage', exitCode: 1, complete: true });
    expect(await runDeltaCheck(options)).toMatchObject({
      status: 'cannot-judge',
      message: expect.stringContaining('failed with exit 1'),
    });
  });

  it('refuses outside a git repository and refuses invalid options', async () => {
    expect(await runDeltaCheck({ cwd: tempDir() })).toMatchObject({
      status: 'cannot-judge',
      exitCode: EXIT.cannotJudge,
    });
    expect(await runDeltaCheck({ cwd: process.cwd(), threshold: 120 })).toMatchObject({
      status: 'usage-error',
      message: 'threshold in the options must be a number from 0 to 100',
    });
  });
});

describe('writeStamp', () => {
  it('stamps every auto detected report next to each other, or only the named one', async () => {
    const repo = repoWithChange('coverage', 'pkg/lib/a.js');
    repo.write('coverage/coverage-final.json', '{}');
    const both = await writeStamp({ cwd: repo.dir, exitCode: 0, complete: true });
    expect(both.file).toBe(path.join(repo.dir, 'coverage', 'delta-stamp.json'));
    expect(both.stamp?.reports.map((r) => r.path)).toEqual(['coverage-final.json', 'lcov.info']);
    const named = await writeStamp({ cwd: repo.dir, report: 'coverage/lcov.info', exitCode: 0 });
    expect(named.stamp?.reports.map((r) => r.path)).toEqual(['lcov.info', 'coverage-final.json']);
  });

  it('refuses without a report', async () => {
    const repo = makeRepo();
    repo.commit('chore: empty');
    expect(await writeStamp({ cwd: repo.dir, exitCode: 0 })).toMatchObject({
      status: 'cannot-judge',
      exitCode: EXIT.cannotJudge,
    });
  });
});
