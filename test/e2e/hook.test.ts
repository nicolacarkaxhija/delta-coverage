import { execFileSync, spawn, spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { beforeAll, describe, expect, it } from 'vitest';
import { PACK, makeProject, type Project } from '../support/project';

const ROOT = path.resolve(__dirname, '..', '..');
const BOX = PACK.replace(
  'module.exports = {',
  'function box(p) {\n  return { box: p };\n}\n\nmodule.exports = { box: box,',
);

const CLI = path.join(ROOT, 'bin', 'cli.js');

function withHook(command = `exec node "${CLI}" check --mode pre-push`): Project {
  const p = makeProject('nyc');
  const hooks = path.join(p.dir, '.git', 'hooks');
  fs.mkdirSync(hooks, { recursive: true });
  const hook = path.join(hooks, 'pre-push');
  fs.writeFileSync(hook, `#!/bin/sh\n${command}\n`);
  fs.chmodSync(hook, 0o755);
  p.git('config', 'core.hooksPath', hooks);
  p.git('checkout', '-q', '-b', 'feature/clean', 'main');
  p.write('README.md', 'Fixture project, documented.\n');
  p.commit('docs: readme');
  p.git('checkout', '-q', '-b', 'feature/untested', 'main');
  p.write('lib/pack.js', BOX);
  p.commit('feat: box');
  return p;
}

function push(p: Project, ...args: string[]) {
  const run = spawnSync(
    'git',
    ['-c', `core.hooksPath=${path.join(p.dir, '.git', 'hooks')}`, 'push', ...args],
    {
      cwd: p.dir,
      encoding: 'utf8',
    },
  );
  return { code: run.status, output: `${run.stdout}${run.stderr}` };
}

describe('a real pre-push hook running the built CLI', () => {
  beforeAll(() => {
    execFileSync('npm', ['run', 'build'], { cwd: ROOT, stdio: 'ignore' });
  });

  it('A17 lets the clean branch through while the untested one is checked out', async () => {
    const p = withHook();
    p.git('checkout', '-q', 'feature/clean');
    await p.test();
    p.git('checkout', '-q', 'feature/untested');
    expect(push(p, 'origin', 'feature/clean').code).toBe(0);
  });

  it('A18 lets a branch delete through', async () => {
    const p = withHook();
    p.git('push', '-q', '--no-verify', 'origin', 'feature/clean');
    const run = push(p, 'origin', '--delete', 'feature/clean');
    expect(run.code).toBe(0);
    expect(run.output).toContain('Skipped feature/clean: deleted');
  });

  it('A19 lets a tag through', async () => {
    const p = withHook();
    p.git('tag', 'v1', 'main');
    const run = push(p, 'origin', 'v1');
    expect(run.code).toBe(0);
    expect(run.output).toContain('Skipped refs/tags/v1: tag');
  });

  it('A20 blocks the untested branch pushed while the clean one is checked out', async () => {
    const p = withHook();
    await p.test();
    p.git('checkout', '-q', 'feature/clean');
    const run = push(p, 'origin', 'feature/untested');
    expect(run.code).not.toBe(0);
    expect(run.output).toContain('lib/pack.js:18-19 not covered');
  });

  it('PP09b blocks a push whose hook drops standard input', async () => {
    const p = withHook(`node "${CLI}" check --mode pre-push < /dev/null`);
    await p.test();
    const run = push(p, 'origin', 'feature/untested');
    expect(run.code).not.toBe(0);
    expect(run.output).toContain("the hook runner did not pass git's standard input to the check");
  });

  it('RUN01 gives up quickly on a standard input that is never written or closed', async () => {
    const p = withHook();
    const started = Date.now();
    const child = spawn('node', [CLI, 'check', '--mode', 'pre-push'], { cwd: p.dir });
    let err = '';
    child.stderr.on('data', (chunk: Buffer) => (err += chunk.toString()));
    const code = await new Promise<number | null>((resolve) => child.on('close', resolve));
    expect(code).toBe(2);
    expect(err).toContain('no pre-push input');
    expect(Date.now() - started).toBeLessThan(10000);
    child.stdin.destroy();
  });

  it('RP01 reproduces a verdict by running the printed line in a shell, config file included', async () => {
    const p = withHook();
    p.git('checkout', '-q', 'feature/untested');
    p.write('conf/delta.json', JSON.stringify({ coverageDir: 'out' }));
    p.commit('chore: config');
    p.coverage();
    fs.renameSync(path.join(p.dir, 'coverage'), path.join(p.dir, 'out'));
    const stamped = await p.cli([
      'stamp',
      '--exit-code',
      '0',
      '--complete',
      '--config',
      'conf/delta.json',
    ]);
    expect(stamped.code).toBe(0);
    const first = await p.cli(['--config', 'conf/delta.json']);
    expect(first.code).toBe(1);
    const line = first.out.split('\n').find((l) => l.startsWith('Reproduce: ')) as string;
    fs.mkdirSync(path.join(p.dir, 'node_modules', '.bin'), { recursive: true });
    fs.symlinkSync(CLI, path.join(p.dir, 'node_modules', '.bin', 'delta-coverage'));
    const again = spawnSync('sh', ['-c', line.slice('Reproduce: '.length)], {
      cwd: p.dir,
      encoding: 'utf8',
    });
    expect([again.status, again.stdout]).toEqual([
      1,
      expect.stringContaining('lib/pack.js:18-19 not covered'),
    ]);
  });
});
