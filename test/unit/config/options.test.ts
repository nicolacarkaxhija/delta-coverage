import { describe, expect, it } from 'vitest';
import { DEFAULTS, STAMP_BY_MODE, mergeOptions, validateOptions } from '@/config/options';

describe('validateOptions', () => {
  it('keeps valid settings and drops undefined ones', () => {
    const raw = {
      mode: 'ci',
      threshold: 90,
      branches: false,
      include: ['lib/**'],
      base: 'main',
      head: undefined,
    };
    expect(validateOptions(raw, 'in x')).toEqual({
      mode: 'ci',
      threshold: 90,
      branches: false,
      include: ['lib/**'],
      base: 'main',
    });
  });

  it('refuses unknown names and values of the wrong type or range', () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ checkMode: 'line' }, 'unknown option checkMode in x; known options: mode, base,'],
      [{ mode: 'lines' }, 'mode in x must be one of branch, pre-push, ci'],
      [{ include: 'lib/**' }, 'include in x must be a list of globs'],
      [{ exclude: [1] }, 'exclude in x must be a list of globs'],
      [{ threshold: '80' }, 'threshold in x must be a number from 0 to 100'],
      [{ threshold: Number.NaN }, 'threshold in x must be a number from 0 to 100'],
      [{ threshold: -1 }, 'threshold in x must be a number from 0 to 100'],
      [{ threshold: 101 }, 'threshold in x must be a number from 0 to 100'],
      [{ branches: 'no' }, 'branches in x must be a boolean'],
      [{ remote: 1 }, 'remote in x must be a string'],
    ];
    for (const [raw, message] of cases) expect(() => validateOptions(raw, 'in x')).toThrow(message);
  });
});

describe('mergeOptions', () => {
  it('lets the config file win over the defaults and the flags win over the config file', () => {
    const merged = mergeOptions(
      { threshold: 50, target: 'develop', mode: 'ci' },
      { threshold: 70 },
    );
    expect(merged).toEqual({ ...DEFAULTS, threshold: 70, target: 'develop', mode: 'ci' });
  });

  it('defaults to a strict gate with a stamp, except in ci mode', () => {
    expect([DEFAULTS.threshold, DEFAULTS.branches, DEFAULTS.onMissingCoverage]).toEqual([
      100,
      true,
      'fail',
    ]);
    expect(STAMP_BY_MODE).toEqual({ branch: 'required', 'pre-push': 'required', ci: 'optional' });
  });
});
