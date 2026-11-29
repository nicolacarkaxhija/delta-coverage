import { execFileSync, spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { beforeAll, describe, expect, it } from 'vitest';
import { PACK, makeProject, type Project } from '../support/project';

const ROOT = path.resolve(__dirname, '..', '..');
const BOX = PACK.replace(
  'module.exports = {',
  'function box(p) {\n  return { box: p };\n}\n\nmodule.exports = { box: box,',
);

function withHook(): Project {
  const p = makeProject('nyc');
  const hooks = path.join(p.dir, '.git', 'hooks');
  fs.mkdirSync(hooks, { recursive: true });
  const hook = path.join(hooks, 'pre-push');
  fs.writeFileSync(
    hook,
    `#!/bin/sh\nexec node "${path.join(ROOT, 'bin', 'cli.js')}" check --mode pre-push --remote "$1"\n`,
  );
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
    expect(run.output).toContain('lib/pack.js:19 not covered');
  });
});
