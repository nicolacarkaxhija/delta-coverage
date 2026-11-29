import { describe, expect, it } from 'vitest';
import { PACK, makeProject } from '../support/project';

const LABEL = PACK.replace("'pack of '", "'set of '");

describe('report freshness', () => {
  it('A11 refuses a report made before the commit being judged', async () => {
    const p = makeProject('nyc');
    await p.test();
    p.write(
      'lib/pack.js',
      PACK.replace(
        "'use strict';\n",
        "'use strict';\n\nfunction wrap(p) {\n  return { item: p };\n}\n",
      ),
    );
    p.commit('feat: wrap');
    const run = await p.cli([]);
    expect(run.code).toBe(2);
    expect(run.err).toMatch(
      /cannot judge: the report was made at [0-9a-f]{12} but feature\/pack is at [0-9a-f]{12}/,
    );
    expect(run.err.split('\n')).toHaveLength(1);
  });

  it('A12 refuses a report from a partial run', async () => {
    const p = makeProject('nyc');
    p.write('lib/pack.js', LABEL);
    p.commit('feat: label');
    const status = p.coverage('pack');
    await p.cli(['stamp', '--exit-code', String(status)]);
    const run = await p.cli([]);
    expect(run.code).toBe(2);
    expect(run.err).toContain('was not marked complete');
  });

  it('A13a refuses an empty report', async () => {
    const p = makeProject('nyc');
    p.write('lib/pack.js', LABEL);
    p.commit('feat: label');
    p.coverage();
    p.write('coverage/coverage-final.json', '{}');
    const run = await p.cli(['--no-stamp']);
    expect(run.code).toBe(2);
    expect(run.err).toContain('lists no files');
  });

  it('A13b refuses a truncated report with one line', async () => {
    const p = makeProject('nyc');
    p.write('lib/pack.js', LABEL);
    p.commit('feat: label');
    p.coverage();
    const text = p.read('coverage/coverage-final.json');
    p.write('coverage/coverage-final.json', text.slice(0, text.length / 2));
    const run = await p.cli(['--no-stamp']);
    expect(run.code).toBe(2);
    expect(run.err).toBe('delta-coverage: cannot judge: the coverage report is not valid JSON');
  });

  it('A13c refuses when there is no report and says what to run', async () => {
    const p = makeProject('nyc');
    p.write('lib/pack.js', LABEL);
    p.commit('feat: label');
    const run = await p.cli([]);
    expect(run.code).toBe(2);
    expect(run.err).toContain('run the tests with coverage');
  });

  it('A22 refuses a report made with uncommitted changes', async () => {
    const p = makeProject('nyc');
    p.write(
      'lib/pack.js',
      PACK.replace(
        'module.exports = {',
        'function box(p) {\n  return { box: p };\n}\n\nmodule.exports = { box: box,',
      ),
    );
    p.commit('feat: box');
    p.write('test/box.test.js', "'use strict';\nrequire('../lib/pack').box(1);\n");
    await p.test();
    const run = await p.cli([]);
    expect(run.code).toBe(2);
    expect(run.err).toContain('uncommitted changes');
  });

  it('A27 refuses a report from a failed test run', async () => {
    const p = makeProject('nyc');
    p.write('lib/pack.js', LABEL);
    p.write('test/broken.test.js', "'use strict';\nthrow new Error('red');\n");
    p.commit('feat: label');
    expect(await p.test()).not.toBe(0);
    const run = await p.cli([]);
    expect(run.code).toBe(2);
    expect(run.err).toContain('failed with exit');
  });

  it('refuses a report changed after it was stamped', async () => {
    const p = makeProject('nyc');
    p.write('lib/pack.js', LABEL);
    p.commit('feat: label');
    await p.test();
    p.write('coverage/coverage-final.json', `${p.read('coverage/coverage-final.json')}\n`);
    const run = await p.cli([]);
    expect(run.code).toBe(2);
    expect(run.err).toContain('changed after it was stamped');
  });

  it('judges without a stamp when asked, and in ci mode when none exists', async () => {
    const p = makeProject('nyc');
    p.write('lib/pack.js', LABEL);
    p.commit('feat: label');
    p.coverage();
    expect((await p.cli(['--no-stamp'])).code).toBe(0);
    expect((await p.cli(['--mode', 'ci', '--base', 'origin/main', '--head', 'HEAD'])).code).toBe(0);
    expect((await p.cli([])).code).toBe(2);
  });

  it('names the configured test command in the remedy', async () => {
    const p = makeProject('nyc');
    p.write('lib/pack.js', LABEL);
    p.commit('feat: label');
    p.coverage();
    const run = await p.cli(['--test-command', 'npm run test:coverage']);
    expect(run.err).toBe(
      'delta-coverage: cannot judge: no stamp next to the coverage report; run npm run test:coverage, then delta-coverage stamp --exit-code <its exit status> --complete',
    );
  });
});
