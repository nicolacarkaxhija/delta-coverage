import { describe, expect, it } from 'vitest';
import { LEGACY, PACK, makeProject, pushLine, type Project } from '../support/project';

const LABEL = PACK.replace("'pack of '", "'set of '");
const ROUNDING = LEGACY.replace('Math.round(value * 100)', 'Math.round(value * 100 + 0.0001)');

/** Publishes a branch from a start point, with an untested edit to the legacy module on it when asked. */
function line(p: Project, name: string, from: string, untested: boolean): void {
  p.git('checkout', '-q', '-b', name, from);
  if (untested) {
    p.write('lib/legacy.js', ROUNDING);
    p.commit(`fix: rounding on ${name}`);
  }
  p.git('push', '-q', 'origin', name);
}

/** Starts a branch from a remote line and makes one tested change on it. */
function forkAndLabel(p: Project, name: string, from: string): void {
  p.git('checkout', '-q', '-b', name, from);
  p.write('lib/pack.js', LABEL);
  p.commit('feat: label');
}

describe('own commits', () => {
  it('PP05 charges only the own commits after a rebase onto a moved target and a force push', async () => {
    const p = makeProject('nyc');
    p.write('lib/pack.js', LABEL);
    p.commit('feat: label');
    p.git('push', '-q', 'origin', 'feature/pack');
    const remoteSha = p.git('rev-parse', 'HEAD');
    p.git('checkout', '-q', 'main');
    p.write('lib/legacy.js', ROUNDING);
    p.commit('fix: rounding by someone else');
    p.git('push', '-q', 'origin', 'main');
    p.git('checkout', '-q', 'feature/pack');
    p.git('rebase', '-q', 'origin/main');
    await p.test();
    const run = await p.cli(['--mode', 'pre-push'], {
      stdin: pushLine(p, 'feature/pack', remoteSha),
    });
    expect(run.out).toContain('PASS: 1 of 1 changed lines covered');
    expect(run.code).toBe(0);
  });

  it('judges only the commits not yet on the remote branch after a fast forward push', async () => {
    const p = makeProject('nyc');
    p.write('lib/legacy.js', ROUNDING);
    p.commit('fix: rounding, pushed before');
    p.git('push', '-q', 'origin', 'feature/pack');
    const remoteSha = p.git('rev-parse', 'HEAD');
    p.write('lib/pack.js', LABEL);
    p.commit('feat: label');
    await p.test();
    const run = await p.cli(['--mode', 'pre-push'], {
      stdin: pushLine(p, 'feature/pack', remoteSha),
    });
    expect([run.code, run.out.includes('PASS: 1 of 1 changed lines covered')]).toEqual([0, true]);
  });
});

describe('target lines', () => {
  it('measures a hotfix cut from the main line against it, not against develop', async () => {
    const p = makeProject('nyc');
    line(p, 'develop', 'main', false);
    p.git('checkout', '-q', 'main');
    p.write('lib/legacy.js', ROUNDING);
    p.commit('fix: rounding on main only');
    p.git('push', '-q', 'origin', 'main');
    forkAndLabel(p, 'hotfix/label', 'origin/main');
    await p.test();
    const developOnly = await p.cli(['--target', 'develop']);
    expect(developOnly.code).toBe(1);
    expect(developOnly.out).toContain('lib/legacy.js');
    const withLines = await p.cli(['--target', 'develop', '--targets', 'main']);
    expect(withLines.out).toContain('PASS: 1 of 1 changed lines covered');
    p.write('.deltarc.json', JSON.stringify({ target: 'develop', targets: ['main', 'hotfix/*'] }));
    p.git('add', '.deltarc.json');
    p.commit('chore: config');
    await p.test();
    const fromConfig = await p.cli([]);
    expect([fromConfig.code, fromConfig.out]).toEqual([
      0,
      expect.stringContaining('PASS: 1 of 1 changed lines covered'),
    ]);
  });

  it('measures a branch cut from a release line against that line, by pattern', async () => {
    const p = makeProject('nyc');
    line(p, 'develop', 'main', false);
    line(p, 'release/2.1', 'origin/develop', true);
    forkAndLabel(p, 'feature/release-label', 'origin/release/2.1');
    await p.test();
    expect((await p.cli(['--target', 'develop'])).code).toBe(1);
    const run = await p.cli(['--target', 'develop', '--targets', 'release/*']);
    expect(run.out).toContain('PASS: 1 of 1 changed lines covered');
    const json = JSON.parse(
      (await p.cli(['--target', 'develop', '--targets', 'release/*', '--json'])).out,
    );
    expect(json.targets[0].base).toBe(p.git('rev-parse', 'origin/release/2.1'));
  });

  it('measures a branch against the line it forked from most recently', async () => {
    const p = makeProject('nyc');
    line(p, 'develop', 'main', true);
    line(p, 'release/3.0', 'origin/develop', false);
    p.git('checkout', '-q', 'develop');
    p.write('README.md', 'Fixture project, after the release cut.\n');
    p.commit('docs: after the cut');
    p.git('push', '-q', 'origin', 'develop');
    forkAndLabel(p, 'feature/late', 'origin/develop');
    await p.test();
    const run = await p.cli(['--target', 'develop', '--targets', 'release/*', '--json']);
    const result = JSON.parse(run.out);
    expect(result.targets[0].base).toBe(p.git('rev-parse', 'origin/develop'));
    expect(result.status).toBe('pass');
  });

  it('uses the patterns alone when the remote has no HEAD branch and no target is set', async () => {
    const p = makeProject('nyc');
    line(p, 'develop', 'main', true);
    forkAndLabel(p, 'feature/no-head', 'origin/develop');
    p.git('remote', 'set-head', 'origin', '--delete');
    await p.test();
    const run = await p.cli(['--targets', 'develop']);
    expect([run.code, run.out.includes('PASS: 1 of 1 changed lines covered')]).toEqual([0, true]);
    const none = await p.cli(['--targets', 'nothing/*']);
    expect(none.code).toBe(2);
    expect(none.err).toContain('git remote set-head origin --auto');
  });

  it('does not measure a published branch against its own remote copy', async () => {
    const p = makeProject('nyc');
    line(p, 'develop', 'main', false);
    forkAndLabel(p, 'hotfix/own', 'origin/develop');
    p.git('push', '-q', 'origin', 'hotfix/own');
    await p.test();
    const run = await p.cli(['--target', 'develop', '--targets', 'hotfix/*']);
    expect(run.out).toContain('PASS: 1 of 1 changed lines covered');
  });
});
