import { describe, expect, it } from 'vitest';
import { DeltaError, EXIT, cannotJudge, exitCodeOf, toError, usageError } from '@/errors';

describe('EXIT', () => {
  it('keeps one distinct code per outcome', () => {
    expect(EXIT).toEqual({ pass: 0, coverageMissing: 1, cannotJudge: 2, usage: 3 });
  });
});

describe('usageError and cannotJudge', () => {
  it('build named errors of their kind', () => {
    const usage = usageError('bad flag');
    expect([usage instanceof DeltaError, usage.kind, usage.message, usage.name]).toEqual([
      true,
      'usage',
      'bad flag',
      'DeltaError',
    ]);
    expect(cannotJudge('no report').kind).toBe('cannot-judge');
  });
});

describe('exitCodeOf', () => {
  it('maps usage errors to 3 and everything else to 2', () => {
    expect([
      exitCodeOf(usageError('x')),
      exitCodeOf(cannotJudge('x')),
      exitCodeOf(new Error('x')),
      exitCodeOf('x'),
    ]).toEqual([3, 2, 2, 2]);
  });
});

describe('toError', () => {
  it('keeps an Error and wraps anything else', () => {
    const error = new Error('x');
    expect(toError(error)).toBe(error);
    expect(toError('plain').message).toBe('plain');
  });
});
