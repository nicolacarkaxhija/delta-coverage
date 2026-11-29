import { describe, expect, it } from 'vitest';
import { judge, type VerdictRules } from '@/verdict/verdict';
import type { ChangeSet } from '@/git/changes';
import type { CoverageModel, FileCoverage } from '@/report/model';
import type { Measurement } from '@/measure/measured';

const STRICT: VerdictRules = { threshold: 100, branches: true, onMissingCoverage: 'fail' };

function coverage(
  lines: Record<number, number>,
  branches: Record<number, number[]> = {},
): FileCoverage {
  return {
    lines: new Map(Object.entries(lines).map(([l, h]) => [Number(l), h])),
    branches: new Map(
      Object.entries(branches).map(([l, hits]) => [
        Number(l),
        hits.map((h, index) => ({ block: `L${l}`, index, hits: h })),
      ]),
    ),
  };
}

function changed(entries: Record<string, Array<number | [number, string]>>): ChangeSet {
  return new Map(
    Object.entries(entries).map(([file, lines]) => [
      file,
      lines.map((l) =>
        Array.isArray(l) ? { line: l[0], text: l[1] } : { line: l, text: 'code();' },
      ),
    ]),
  );
}

const byName = (kinds: Record<string, Measurement>) => (file: string) =>
  kinds[file] ?? 'unmeasured';

describe('judge', () => {
  it('charges only executable code lines and the branch arms on changed lines', () => {
    const model: CoverageModel = new Map([
      ['a.js', coverage({ 1: 1, 2: 0, 4: 0 }, { 1: [1, 0], 3: [0] })],
    ]);
    const changes = changed({ 'a.js': [1, 2, 3, [4, '  // only a comment']] });
    const verdict = judge(changes, model, byName({ 'a.js': 'measured' }), STRICT);
    expect(verdict).toEqual({
      passed: false,
      files: [
        {
          path: 'a.js',
          missingFromReport: false,
          lines: { covered: 1, total: 2 },
          branches: { taken: 1, total: 3 },
          uncoveredLines: [2],
          untakenBranches: [
            { line: 1, arm: 2, arms: 2 },
            { line: 3, arm: 1, arms: 1 },
          ],
          notJudgedLines: [],
        },
      ],
      lines: { covered: 1, total: 2 },
      branches: { taken: 1, total: 3 },
      notMeasured: [],
      warnings: [],
      notJudged: 0,
    });
  });

  it('counts an arm that spans several changed lines once, by its position in its branch point', () => {
    const arm = (index: number, hits: number) => ({ block: 'b1', index, hits });
    const model: CoverageModel = new Map([
      [
        'a.js',
        {
          lines: new Map([[1, 1]]),
          branches: new Map([
            [1, [arm(0, 1)]],
            [2, [arm(2, 0)]],
            [3, [arm(2, 0)]],
          ]),
        },
      ],
    ]);
    const verdict = judge(
      changed({ 'a.js': [1, 2, 3] }),
      model,
      byName({ 'a.js': 'measured' }),
      STRICT,
    );
    expect([verdict.branches, verdict.files[0].untakenBranches]).toEqual([
      { taken: 1, total: 2 },
      [{ line: 2, arm: 3, arms: 3 }],
    ]);
  });

  it('counts the changed code lines a statement start report has no record for', () => {
    const model: CoverageModel = new Map([['a.js', coverage({ 1: 1 })]]);
    const changes = changed({
      'a.js': [
        [1, 'run();'],
        [2, '  label: name.trim()'],
        [3, '  });'],
      ],
    });
    const classify = byName({ 'a.js': 'measured' });
    expect(judge(changes, model, classify, { ...STRICT, statementRanges: false }).notJudged).toBe(
      1,
    );
    expect(judge(changes, model, classify, STRICT).notJudged).toBe(0);
  });

  it('ignores branches when they are switched off', () => {
    const model: CoverageModel = new Map([['a.js', coverage({ 1: 1 }, { 1: [1, 0] })]]);
    const verdict = judge(changed({ 'a.js': [1] }), model, byName({ 'a.js': 'measured' }), {
      ...STRICT,
      branches: false,
    });
    expect(verdict.passed).toBe(true);
    expect(verdict.branches).toEqual({ taken: 0, total: 0 });
  });

  it('compares counts, never rounded percentages, for lines and for branches', () => {
    const lines = Object.fromEntries(
      Array.from({ length: 200 }, (_, i) => [i + 1, i < 159 ? 1 : 0]),
    );
    const model: CoverageModel = new Map([['a.js', coverage(lines)]]);
    const changes = changed({ 'a.js': Array.from({ length: 200 }, (_, i) => i + 1) });
    const classify = byName({ 'a.js': 'measured' });
    expect(judge(changes, model, classify, { ...STRICT, threshold: 80 }).passed).toBe(false);
    expect(judge(changes, model, classify, { ...STRICT, threshold: 79.5 }).passed).toBe(true);
    const branchy: CoverageModel = new Map([['b.js', coverage({ 1: 1 }, { 1: [1, 0, 0] })]]);
    expect(
      judge(changed({ 'b.js': [1] }), branchy, byName({ 'b.js': 'measured' }), {
        ...STRICT,
        threshold: 34,
      }).passed,
    ).toBe(false);
  });

  it('judges the whole change set at once, not file by file', () => {
    const model: CoverageModel = new Map([
      ['a.js', coverage({ 1: 1, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1, 7: 1, 8: 1, 9: 0 })],
      ['b.js', coverage({ 1: 0 })],
    ]);
    const changes = changed({ 'b.js': [1], 'a.js': [1, 2, 3, 4, 5, 6, 7, 8, 9] });
    const verdict = judge(changes, model, byName({ 'a.js': 'measured', 'b.js': 'measured' }), {
      ...STRICT,
      threshold: 80,
    });
    expect(verdict.passed).toBe(true);
    expect(verdict.lines).toEqual({ covered: 8, total: 10 });
    expect(verdict.files.map((f) => f.path)).toEqual(['a.js', 'b.js']);
  });

  it('counts the code lines of a file missing from the report as not covered under the fail policy', () => {
    const verdict = judge(
      changed({
        'new.js': [
          [1, 'x();'],
          [2, ''],
          [3, 'y();'],
        ],
      }),
      new Map(),
      byName({ 'new.js': 'expected' }),
      STRICT,
    );
    expect(verdict.passed).toBe(false);
    expect(verdict.files).toEqual([
      {
        path: 'new.js',
        missingFromReport: true,
        lines: { covered: 0, total: 2 },
        branches: { taken: 0, total: 0 },
        uncoveredLines: [1, 3],
        untakenBranches: [],
        notJudgedLines: [],
      },
    ]);
  });

  it('only warns about such a file under warn, and names it as not measured under skip', () => {
    const changes = changed({ 'new.js': [1], 'page.html': [1] });
    const classify = byName({ 'new.js': 'expected' });
    const warned = judge(changes, new Map(), classify, { ...STRICT, onMissingCoverage: 'warn' });
    expect([warned.passed, warned.warnings, warned.notMeasured]).toEqual([
      true,
      ['new.js'],
      ['page.html'],
    ]);
    const skipped = judge(changes, new Map(), classify, { ...STRICT, onMissingCoverage: 'skip' });
    expect([skipped.passed, skipped.warnings, skipped.notMeasured]).toEqual([
      true,
      [],
      ['new.js', 'page.html'],
    ]);
  });

  it('leaves out measured files whose changed lines are not executable, and passes an empty change set', () => {
    const model: CoverageModel = new Map([['a.js', coverage({ 5: 0 })]]);
    const verdict = judge(changed({ 'a.js': [1] }), model, byName({ 'a.js': 'measured' }), STRICT);
    expect([verdict.passed, verdict.files]).toEqual([true, []]);
  });
});
