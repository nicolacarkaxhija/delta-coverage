import { describe, expect, it } from 'vitest';
import { PACK, makeProject } from '../support/project';

const NO_INPUT =
  "delta-coverage: cannot judge: no pre-push input; the hook runner did not pass git's standard input to the check";
const BOX = PACK.replace(
  'module.exports = {',
  'function box(p) {\n  return { box: p };\n}\n\nmodule.exports = { box: box,',
);

describe('pre-push input', () => {
  it('PP09 refuses empty input by default, also on a branch with untested code', async () => {
    const p = makeProject('nyc');
    p.write('lib/pack.js', BOX);
    p.commit('feat: box');
    await p.test();
    const run = await p.cli(['--mode', 'pre-push'], { stdin: '' });
    expect([run.code, run.out, run.err]).toEqual([2, '', NO_INPUT]);
    const blank = await p.cli(['--mode', 'pre-push'], { stdin: '\n\n' });
    expect(blank.code).toBe(2);
  });

  it('passes empty input when the flag or the config says pass', async () => {
    const p = makeProject('nyc');
    const flag = await p.cli(['--mode', 'pre-push', '--on-empty-input', 'pass'], { stdin: '' });
    expect([flag.code, flag.out]).toEqual([0, 'PASS: nothing to judge']);
    p.write('.deltarc.json', JSON.stringify({ onEmptyInput: 'pass' }));
    const config = await p.cli(['--mode', 'pre-push'], { stdin: '' });
    expect([config.code, config.out]).toEqual([0, 'PASS: nothing to judge']);
    const strict = await p.cli(['--mode', 'pre-push', '--on-empty-input', 'cannot-judge'], {
      stdin: '',
    });
    expect(strict.code).toBe(2);
  });

  it('refuses an unknown empty input policy with exit 3', async () => {
    const p = makeProject('nyc');
    const run = await p.cli(['--mode', 'pre-push', '--on-empty-input', 'skip']);
    expect(run.code).toBe(3);
    expect(run.err).toContain('onEmptyInput on the command line must be one of cannot-judge, pass');
  });
});
