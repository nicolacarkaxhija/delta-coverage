import { describe, expect, it } from 'vitest';
import { formatLines, renderJson, renderText, toRanges } from '@/render/text';
import type { CheckResult, TargetResult } from '@/check';

const TARGET: TargetResult = {
  ref: 'feature/x',
  base: 'b'.repeat(40),
  head: 'h'.repeat(40),
  reproduce: 'delta-coverage check --mode ci --base b --head h',
  passed: false,
  files: [
    {
      path: 'lib/a.js',
      missingFromReport: false,
      lines: { covered: 1, total: 4 },
      branches: { taken: 1, total: 3 },
      uncoveredLines: [3, 4, 5],
      notJudgedLines: [],
      untakenBranches: [
        { line: 7, arm: 2, arms: 2 },
        { line: 9, arm: 1, arms: 1 },
      ],
    },
    {
      path: 'lib/b.js',
      missingFromReport: false,
      lines: { covered: 1, total: 1 },
      branches: { taken: 0, total: 1 },
      uncoveredLines: [],
      notJudgedLines: [],
      untakenBranches: [{ line: 2, arm: 1, arms: 1 }],
    },
    {
      path: 'lib/new.js',
      missingFromReport: true,
      lines: { covered: 0, total: 2 },
      branches: { taken: 0, total: 0 },
      uncoveredLines: [1, 3],
      notJudgedLines: [],
      untakenBranches: [],
    },
    {
      path: 'lib/ok.js',
      missingFromReport: false,
      lines: { covered: 1, total: 1 },
      branches: { taken: 0, total: 0 },
      uncoveredLines: [],
      notJudgedLines: [],
      untakenBranches: [],
    },
  ],
  lines: { covered: 3, total: 7 },
  branches: { taken: 1, total: 4 },
  notMeasured: ['README.md'],
  warnings: ['lib/late.js'],
  notJudged: 0,
};

const base = (over: Partial<CheckResult>): CheckResult => ({
  status: 'fail',
  exitCode: 1,
  targets: [],
  skipped: [],
  ...over,
});

describe('formatLines', () => {
  it('compresses runs into ranges', () => {
    expect(formatLines([9, 3, 4, 5])).toBe('3-5, 9');
  });
});

describe('renderText', () => {
  it('lists uncovered lines and untaken branches per file, the skips, one summary line and the reproduce line', () => {
    const result = base({
      targets: [TARGET],
      skipped: [{ ref: 'v1', reason: 'tag' }],
      threshold: 100,
    });
    expect(renderText(result)).toEqual({
      out: [
        'Skipped v1: tag',
        'feature/x (hhhhhhhhhhhh, base bbbbbbbbbbbb)',
        '  lib/a.js:3-5 not covered',
        '  lib/a.js:7 branch 2 of 2, 9 branch 1 of 1 not taken',
        '  lib/b.js:2 branch 1 of 1 not taken',
        '  lib/new.js: not in the coverage report, so lines 1, 3 count as not covered',
        'Warning: not in the coverage report though they should be: lib/late.js',
        'Not measured: README.md',
        'FAIL: 3 of 7 changed lines covered, 1 of 4 branches taken',
        'Reproduce: delta-coverage check --mode ci --base b --head h',
      ],
      err: [],
    });
  });

  it('puts the report note first and counts the lines the report cannot judge', () => {
    const one = { ...TARGET, passed: true, files: [], notMeasured: [], warnings: [], notJudged: 1 };
    const two = { ...one, notJudged: 2 };
    expect(
      renderText(
        base({
          status: 'pass',
          exitCode: 0,
          targets: [one, two],
          report: { file: 'c/coverage-final.json', format: 'istanbul', note: 'Read the JSON' },
        }),
      ).out,
    ).toEqual([
      'Read the JSON',
      'feature/x (hhhhhhhhhhhh, base bbbbbbbbbbbb)',
      '1 changed line not judged: lcov has no statement ranges or branch locations; add the json reporter',
      'PASS: 3 of 7 changed lines covered, 1 of 4 branches taken',
      'feature/x (hhhhhhhhhhhh, base bbbbbbbbbbbb)',
      '2 changed lines not judged: lcov has no statement ranges or branch locations; add the json reporter',
      'PASS: 3 of 7 changed lines covered, 1 of 4 branches taken',
    ]);
  });

  it('names a threshold below 100 and keeps a passing result short', () => {
    const passing = { ...TARGET, passed: true, files: [], notMeasured: [], warnings: [] };
    expect(
      renderText(base({ status: 'pass', exitCode: 0, targets: [passing], threshold: 80 })).out,
    ).toEqual([
      'feature/x (hhhhhhhhhhhh, base bbbbbbbbbbbb)',
      'PASS: 3 of 7 changed lines covered, 1 of 4 branches taken (threshold 80)',
    ]);
    expect(renderText(base({ status: 'pass', exitCode: 0 })).out).toEqual([
      'PASS: nothing to judge',
    ]);
  });

  it('prints one line on standard error when it cannot judge or the usage is wrong', () => {
    expect(renderText(base({ status: 'cannot-judge', exitCode: 2, message: 'no report' }))).toEqual(
      {
        out: [],
        err: ['delta-coverage: cannot judge: no report'],
      },
    );
    expect(
      renderText(base({ status: 'usage-error', exitCode: 3, message: 'bad flag' })).err,
    ).toEqual(['delta-coverage: bad flag; see delta-coverage --help']);
  });
});

describe('renderJson', () => {
  it('prints the result without the error object', () => {
    const json = JSON.parse(
      renderJson(
        base({ status: 'cannot-judge', exitCode: 2, message: 'x', error: new Error('x') }),
      ),
    );
    expect(json).toEqual({
      status: 'cannot-judge',
      exitCode: 2,
      message: 'x',
      targets: [],
      skipped: [],
    });
  });
});

describe('toRanges', () => {
  it('groups unsorted, repeated numbers into inclusive ranges', () => {
    expect(toRanges([9, 3, 4, 5, 3, 12])).toEqual([
      [3, 5],
      [9, 9],
      [12, 12],
    ]);
    expect(toRanges([])).toEqual([]);
  });
});
