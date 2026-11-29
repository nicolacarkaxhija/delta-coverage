import { describe, expect, it } from 'vitest';
import { parseArgs } from '@/cli/args';

const NONE = { json: false, debug: false, complete: false, config: undefined, exitCode: undefined };

describe('parseArgs', () => {
  it('answers help and version before anything else', () => {
    expect(parseArgs(['--threshold', 'x', '-h']).command).toBe('help');
    expect(parseArgs(['--help']).command).toBe('help');
    expect(parseArgs(['-V']).command).toBe('version');
    expect(parseArgs(['stamp', '--version']).command).toBe('version');
  });

  it('runs check by default and reads typed settings, inline values and repeated lists', () => {
    expect(parseArgs([])).toEqual({ command: 'check', options: {}, ...NONE });
    const parsed = parseArgs([
      'check',
      '--mode=ci',
      '--base',
      'main',
      '--threshold',
      '87.5',
      '--include',
      'lib/**',
      '--include=src/**',
      '--no-branches',
      '--ignore-whitespace',
      '--json',
      '--debug',
      '--config',
      'conf.json',
    ]);
    expect(parsed).toEqual({
      command: 'check',
      options: {
        mode: 'ci',
        base: 'main',
        threshold: 87.5,
        include: ['lib/**', 'src/**'],
        branches: false,
        ignoreWhitespace: true,
      },
      json: true,
      debug: true,
      complete: false,
      config: 'conf.json',
      exitCode: undefined,
    });
  });

  it('turns --no-stamp into the ignore policy', () => {
    expect(parseArgs(['--no-stamp']).options).toEqual({ stamp: 'ignore' });
  });

  it('reads the stamp command flags', () => {
    expect(
      parseArgs(['stamp', '--exit-code', '-1', '--complete', '--coverage-dir', 'out']),
    ).toEqual({
      command: 'stamp',
      options: { coverageDir: 'out' },
      ...NONE,
      exitCode: -1,
      complete: true,
    });
  });

  it('refuses malformed input with usage errors', () => {
    const cases: Array<[string[], string]> = [
      [['--threshold', '8O'], '--threshold must be a number, got 8O'],
      [['stamp', '--exit-code', '1.5'], '--exit-code must be an integer, got 1.5'],
      [['--mode', 'lines'], 'mode on the command line must be one of branch, pre-push, ci'],
      [['--base'], '--base needs a value'],
      [['extra'], 'unexpected argument extra'],
      [['--nope'], 'unknown flag --nope for check'],
      [['--no-mode'], 'unknown flag --no-mode for check'],
      [['--complete'], 'unknown flag --complete for check'],
      [['stamp', '--mode', 'ci'], 'unknown flag --mode for stamp'],
      [['--branches=false'], '--branches takes no value'],
      [['--no-stamp=1'], '--no-stamp takes no value'],
    ];
    for (const [argv, message] of cases) expect(() => parseArgs(argv)).toThrow(message);
  });
});
