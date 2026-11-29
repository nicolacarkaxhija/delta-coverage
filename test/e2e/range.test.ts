import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import { LEGACY, PACK, PACK_TEST, makeProject, pushLine } from '../support/project';

const LABEL = PACK.replace("'pack of '", "'set of '");
const BOX = PACK.replace(
  'module.exports = {',
  'function box(p) {\n  return { box: p };\n}\n\nmodule.exports = { box: box,',
);

describe('which commits are judged', () => {
  it('A02 lets the config file win over defaults and the flags win over the config file', async () => {
    const p = makeProject('nyc');
    p.write('.deltarc.json', JSON.stringify({ threshold: 50, target: 'main', branches: false }));
    p.write(
      'lib/pack.js',
      PACK.replace("'pack of '", "'set of '").replace("return 'single';", "return 'one';"),
    );
    p.commit('feat: labels');
    await p.test();
    const fromConfig = await p.cli([]);
    expect(fromConfig.code).toBe(0);
    expect(fromConfig.out).toContain('1 of 2 changed lines covered');
    const fromFlag = await p.cli(['--threshold', '100']);
    expect(fromFlag.code).toBe(1);
  });

  it('A16 takes the base from the remote HEAD branch, never a fixed branch name', async () => {
    const p = makeProject('nyc');
    p.write('lib/pack.js', LABEL);
    p.commit('feat: label');
    await p.test();
    const run = await p.cli([]);
    expect(run.code).toBe(0);
    p.git('remote', 'set-head', 'origin', '--delete');
    const without = await p.cli([]);
    expect(without.code).toBe(2);
    expect(without.err).toContain('git remote set-head origin --auto');
  });

  it('A15 does not charge lines merged in from another branch', async () => {
    const p = makeProject('nyc');
    p.git('checkout', '-q', '-b', 'release/1', 'main');
    p.write(
      'lib/legacy.js',
      LEGACY.replace('Math.round(value * 100)', 'Math.round(value * 100 + 0.0001)'),
    );
    p.commit('fix: rounding by someone else');
    p.git('push', '-q', 'origin', 'release/1');
    p.git('checkout', '-q', 'feature/pack');
    p.write('lib/pack.js', LABEL);
    p.commit('feat: label');
    p.git('merge', '-q', '--no-edit', 'origin/release/1');
    await p.test();
    const run = await p.cli([]);
    expect(run.code).toBe(0);
    expect(run.out).toContain('PASS: 1 of 1 changed lines covered');
  });

  it('charges the lines a merge commit itself changes, not the lines it brings in', async () => {
    const p = makeProject('nyc');
    p.git('checkout', '-q', '-b', 'other', 'main');
    p.write(
      'lib/legacy.js',
      LEGACY.replace('var factor = 1 + rate;', 'var factor = 1 + rate / 100;'),
    );
    p.commit('fix: rate in percent');
    p.git('checkout', '-q', 'feature/pack');
    p.write('lib/pack.js', LABEL);
    p.commit('feat: label');
    p.git('merge', '-q', '--no-ff', '--no-commit', 'other');
    p.write(
      'lib/legacy.js',
      p.read('lib/legacy.js').replace('Math.round(value * 100)', 'Math.trunc(value * 100)'),
    );
    p.commit('merge: other, with truncation');
    await p.test();
    const run = await p.cli([]);
    expect(run.code).toBe(1);
    expect(run.out).toContain('lib/legacy.js:10 not covered');
    expect(run.out).toContain('FAIL: 1 of 2 changed lines covered');
  });

  it('B01 and B02 charge nothing extra after merging or rebasing onto a moved main', async () => {
    const p = makeProject('nyc');
    p.write('lib/pack.js', LABEL);
    p.commit('feat: label');
    p.git('checkout', '-q', 'main');
    p.write('lib/legacy.js', LEGACY.replace('value * 100', 'value * 100.0'));
    p.commit('fix: someone else');
    p.git('push', '-q', 'origin', 'main');
    p.git('checkout', '-q', 'feature/pack');
    p.git('merge', '-q', '--no-edit', 'origin/main');
    await p.test();
    expect((await p.cli([])).out).toContain('PASS: 1 of 1 changed lines covered');
    p.git('reset', '-q', '--hard', 'HEAD~1');
    p.git('rebase', '-q', 'origin/main');
    await p.test();
    expect((await p.cli([])).out).toContain('PASS: 1 of 1 changed lines covered');
  });

  it('A21 refuses an unknown revision in ci mode with one line', async () => {
    const p = makeProject('nyc');
    const run = await p.cli(['--mode', 'ci', '--base', '@{upstream}', '--head', 'HEAD']);
    expect(run.code).toBe(2);
    expect(run.err).toBe(
      'delta-coverage: cannot judge: @{upstream} is not a commit in this repository',
    );
  });

  it('passes revisions to git as arguments, never through a shell', async () => {
    const p = makeProject('nyc');
    const run = await p.cli(['--mode', 'ci', '--base', 'main; touch injected', '--head', 'HEAD']);
    expect(run.code).toBe(2);
    expect(fs.existsSync(path.join(p.dir, 'injected'))).toBe(false);
  });
});

describe('pre-push mode', () => {
  function twoBranches() {
    const p = makeProject('nyc');
    p.git('checkout', '-q', '-b', 'feature/clean', 'main');
    p.write('README.md', 'Fixture project, documented.\n');
    p.commit('docs: readme');
    p.git('checkout', '-q', '-b', 'feature/untested', 'main');
    p.write('lib/pack.js', BOX);
    p.commit('feat: box');
    return p;
  }

  it('A17 judges the pushed branch, not the checked out one', async () => {
    const p = twoBranches();
    p.git('checkout', '-q', 'feature/clean');
    await p.test();
    p.git('checkout', '-q', 'feature/untested');
    const run = await p.cli(['--mode', 'pre-push'], { stdin: pushLine(p, 'feature/clean') });
    expect(run.code).toBe(0);
  });

  it('A18 and A19 skip a delete and a tag with a line each', async () => {
    const p = twoBranches();
    const sha = p.git('rev-parse', 'main');
    const stdin = `(delete) ${'0'.repeat(40)} refs/heads/feature/clean ${sha}\nrefs/tags/v1 ${sha} refs/tags/v1 ${'0'.repeat(40)}\n`;
    const run = await p.cli(['--mode', 'pre-push'], { stdin });
    expect(run.code).toBe(0);
    expect(run.out).toBe(
      'Skipped feature/clean: deleted\nSkipped refs/tags/v1: tag\nPASS: nothing to judge',
    );
  });

  it('A20 and B03 fail the untested branch pushed from the clean one', async () => {
    const p = twoBranches();
    await p.test();
    p.git('checkout', '-q', 'feature/clean');
    const run = await p.cli(['--mode', 'pre-push'], { stdin: pushLine(p, 'feature/untested') });
    expect(run.code).toBe(1);
    expect(run.out).toContain('lib/pack.js:18-19 not covered');
  });

  it('judges only the new commits of a branch that exists on the remote', async () => {
    const p = makeProject('nyc');
    p.write('lib/pack.js', BOX);
    p.commit('feat: box, untested');
    p.git('push', '-q', 'origin', 'feature/pack');
    const remoteSha = p.git('rev-parse', 'HEAD');
    p.write('test/box.test.js', `${PACK_TEST}require('../lib/pack').packLabel({ size: 1 });\n`);
    p.write('lib/pack.js', BOX.replace("'single'", "'one'"));
    p.commit('feat: one');
    await p.test();
    const run = await p.cli(['--mode', 'pre-push'], {
      stdin: pushLine(p, 'feature/pack', remoteSha),
    });
    expect(run.code).toBe(0);
    expect(run.out).toContain('PASS: 1 of 1 changed lines covered');
  });

  it('refuses a remote commit that is not in the local repository', async () => {
    const p = makeProject('nyc');
    const run = await p.cli(['--mode', 'pre-push'], {
      stdin: pushLine(p, 'feature/pack', 'a'.repeat(40)),
    });
    expect(run.code).toBe(2);
    expect(run.err).toContain('run: git fetch origin');
  });
});
