import { describe, expect, it } from 'vitest';
import { LEGACY, PACK, makeProject, pushLine } from '../support/project';

const ROUND =
  'function roundPrice(value) {\n  var cents = Math.round(value * 100);\n  return cents / 100;\n}\n\n';
const WITHOUT_ROUND = LEGACY.replace(ROUND, '');
const LABEL = PACK.replace("'pack of '", "'set of '");
const into = (source: string, block: string) =>
  source.replace('module.exports', `${block}module.exports`);

describe('moves and copies', () => {
  it('OC05 charges a function copied inside an untested file', async () => {
    const p = makeProject('nyc');
    p.write('lib/legacy.js', into(LEGACY, ROUND.replace('roundPrice', 'roundPriceUp')));
    p.commit('feat: copy rounding');
    await p.test();
    const run = await p.cli([]);
    expect(run.code).toBe(1);
    expect(run.out).toMatch(/lib\/legacy\.js:\S*16\S* not covered/);
  });

  it('OC05b charges a never called function copied inside a tested file', async () => {
    const p = makeProject('nyc');
    const copy = PACK.slice(PACK.indexOf('function packLabel'), PACK.indexOf('module.exports'));
    p.write('lib/pack.js', into(PACK, copy.replace('packLabel', 'boxLabel')));
    p.commit('feat: copy label');
    await p.test();
    const run = await p.cli([]);
    expect(run.code).toBe(1);
    expect(run.out).toContain('lib/pack.js:');
  });

  it('charges nothing for a function moved inside an untested file', async () => {
    const p = makeProject('nyc');
    p.write(
      'lib/legacy.js',
      WITHOUT_ROUND.replace('function netPrice', `${ROUND}function netPrice`),
    );
    p.commit('refactor: reorder');
    await p.test();
    const run = await p.cli([]);
    expect([run.code, run.out]).toEqual([0, expect.stringContaining('PASS: 0 of 0')]);
  });

  it('charges nothing for a function moved to another file, in one commit or across two', async () => {
    const p = makeProject('nyc');
    p.write('lib/legacy.js', WITHOUT_ROUND);
    p.write('lib/pack.js', into(PACK, ROUND));
    p.commit('refactor: move rounding');
    await p.test();
    expect((await p.cli([])).out).toContain('PASS: 0 of 0');
    p.git('reset', '-q', '--hard', 'main');
    p.write('lib/legacy.js', WITHOUT_ROUND);
    p.commit('refactor: drop rounding here');
    p.write('lib/pack.js', into(PACK, ROUND));
    p.commit('refactor: add rounding there');
    await p.test();
    const run = await p.cli([]);
    expect([run.code, run.out]).toEqual([0, expect.stringContaining('PASS: 0 of 0')]);
  });

  it('charges a new function that a later own commit moves elsewhere', async () => {
    const p = makeProject('nyc');
    const fresh =
      'function triple(value) {\n  var tripled = value * 3;\n  return tripled + 0;\n}\n\n';
    p.write('lib/legacy.js', into(LEGACY, fresh));
    p.commit('feat: triple');
    p.write('lib/legacy.js', LEGACY);
    p.write('lib/pack.js', into(PACK, fresh));
    p.commit('refactor: move triple');
    await p.test();
    const run = await p.cli([]);
    expect(run.code).toBe(1);
    expect(run.out).toContain('lib/pack.js:');
  });
});

describe('reverts and cherry-picks', () => {
  function droppedOnMain() {
    const p = makeProject('nyc');
    p.git('checkout', '-q', 'main');
    p.write('lib/legacy.js', WITHOUT_ROUND.replace('roundPrice: roundPrice', 'roundPrice: null'));
    const dropped = p.commit('refactor: drop rounding');
    p.git('push', '-q', 'origin', 'main');
    p.git('checkout', '-q', '-B', 'feature/pack', 'origin/main');
    p.write('lib/pack.js', LABEL);
    p.commit('feat: label');
    return { p, dropped };
  }

  it('OC04 charges nothing for a revert that restores untested lines', async () => {
    const { p, dropped } = droppedOnMain();
    p.git('revert', '--no-edit', dropped);
    await p.test();
    const run = await p.cli([]);
    expect([run.code, run.out]).toEqual([0, expect.stringContaining('PASS: 1 of 1')]);
  });

  it('charges a commit that claims to revert but does not restore the same lines', async () => {
    const { p, dropped } = droppedOnMain();
    p.write('lib/legacy.js', LEGACY.replace('value * 100', 'value * 1000'));
    p.commit(`Revert "refactor: drop rounding"\n\nThis reverts commit ${dropped}.`);
    await p.test();
    const run = await p.cli([]);
    expect(run.code).toBe(1);
    expect(run.out).toContain('lib/legacy.js:');
  });

  it("OC03 charges a cherry-picked commit of someone else's to the pusher", async () => {
    const p = makeProject('nyc');
    p.git('checkout', '-q', '-b', 'colleague', 'main');
    p.write('lib/legacy.js', LEGACY.replace('value * 100', 'value * 100.0'));
    const picked = p.commit('fix: rounding by someone else');
    p.git('checkout', '-q', 'feature/pack');
    p.git('cherry-pick', picked);
    await p.test();
    const run = await p.cli([]);
    expect(run.code).toBe(1);
    expect(run.out).toContain('lib/legacy.js:10 not covered');
  });
});

describe('speed', () => {
  it('PF03 stays fast after merging a target that touched a large number of files', async () => {
    const p = makeProject('nyc');
    p.write('lib/pack.js', LABEL);
    p.commit('feat: label');
    p.git('push', '-q', 'origin', 'feature/pack');
    const remoteSha = p.git('rev-parse', 'HEAD');
    p.git('checkout', '-q', 'main');
    for (let i = 0; i < 2000; i += 1) p.write(`lib/gen/m${i}.js`, `module.exports = ${i};\n`);
    p.commit('feat: generated modules by someone else');
    p.git('push', '-q', 'origin', 'main');
    p.git('checkout', '-q', 'feature/pack');
    p.git('merge', '-q', '--no-edit', 'origin/main');
    p.write('lib/pack.js', LABEL.replace("return 'single';", "return 'single' + '';"));
    p.commit('feat: single label');
    await p.test();
    const started = Date.now();
    const run = await p.cli(['--mode', 'pre-push'], {
      stdin: pushLine(p, 'feature/pack', remoteSha),
    });
    const elapsed = Date.now() - started;
    expect(run.out).toContain('lib/pack.js:15 not covered');
    expect(elapsed).toBeLessThan(6000);
  });
});
