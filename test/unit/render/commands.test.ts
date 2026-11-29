import { describe, expect, it } from 'vitest';
import { reproduceCommand, settingFlags, shellQuote, stampRemedy } from '@/render/commands';

describe('shellQuote', () => {
  it('leaves safe words alone and single quotes the rest', () => {
    expect(shellQuote('coverage/lcov.info')).toBe('coverage/lcov.info');
    expect(shellQuote("it's here")).toBe("'it'\\''s here'");
  });
});

describe('settingFlags', () => {
  it('writes settings back as flags, leaving range settings out', () => {
    const flags = settingFlags({
      mode: 'pre-push',
      base: 'x',
      head: 'y',
      remote: 'o',
      target: 't',
      threshold: 90,
      branches: false,
      ignoreWhitespace: true,
      include: ['lib/**', 'a b'],
    });
    expect(flags).toEqual([
      '--threshold',
      '90',
      '--no-branches',
      '--ignore-whitespace',
      '--include',
      "'lib/**'",
      '--include',
      "'a b'",
    ]);
  });
});

describe('reproduceCommand', () => {
  it('names the local binary, the resolved range in ci mode, the passed settings and the config file', () => {
    expect(reproduceCommand({ base: 'b1', head: 'h1' }, { report: 'out/lcov.info' })).toBe(
      'npx --no-install delta-coverage check --mode ci --base b1 --head h1 --report out/lcov.info',
    );
    expect(
      reproduceCommand({ base: 'b1', head: 'h1' }, { threshold: 90 }, 'conf/my delta.json'),
    ).toBe(
      "npx --no-install delta-coverage check --mode ci --base b1 --head h1 --threshold 90 --config 'conf/my delta.json'",
    );
  });
});

describe('stampRemedy', () => {
  it('names the test command when one is configured', () => {
    expect(stampRemedy()).toBe(
      'run the tests with coverage, then delta-coverage stamp --exit-code <its exit status> --complete',
    );
    expect(stampRemedy('npm test')).toBe(
      'run npm test, then delta-coverage stamp --exit-code <its exit status> --complete',
    );
  });
});
