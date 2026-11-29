import { describe, expect, it } from 'vitest';
import { PACK, makeProject } from '../support/project';

describe('command line contract', () => {
  it('A23a refuses a malformed threshold with exit 3', async () => {
    const p = makeProject('nyc');
    const run = await p.cli(['--threshold', '8O']);
    expect(run.code).toBe(3);
    expect(run.err).toBe(
      'delta-coverage: --threshold must be a number, got 8O; see delta-coverage --help',
    );
  });

  it('A23b refuses an unknown mode with exit 3', async () => {
    const p = makeProject('nyc');
    const run = await p.cli(['--mode', 'lines']);
    expect(run.code).toBe(3);
    expect(run.err).toContain('mode on the command line must be one of branch, pre-push, ci');
  });

  it('refuses an unknown key in the config file with exit 3', async () => {
    const p = makeProject('nyc');
    p.write('.deltarc.json', JSON.stringify({ checkMode: 'line' }));
    const run = await p.cli([]);
    expect(run.code).toBe(3);
    expect(run.err).toContain('unknown option checkMode in');
  });

  it('prints the verdict as JSON for tools, with the same exit code', async () => {
    const p = makeProject('nyc');
    p.write('lib/pack.js', PACK.replace("return 'single';", "return 'one';"));
    p.commit('feat: single label');
    await p.test();
    const run = await p.cli(['--json']);
    const result = JSON.parse(run.out);
    expect(run.code).toBe(1);
    expect(result).toMatchObject({ status: 'fail', exitCode: 1, threshold: 100 });
    expect(result.targets[0]).toMatchObject({
      ref: 'feature/pack',
      lines: { covered: 0, total: 1 },
      files: [{ path: 'lib/pack.js', uncoveredLines: [15] }],
    });
    expect(result.targets[0].reproduce).toMatch(
      /^npx --no-install delta-coverage check --mode ci --base [0-9a-f]{40} --head [0-9a-f]{40}$/,
    );
  });

  it('reproduces a verdict with the printed command', async () => {
    const p = makeProject('c8');
    p.write('lib/pack.js', PACK.replace("return 'single';", "return 'one';"));
    p.commit('feat: single label');
    await p.test();
    const first = await p.cli(['--json']);
    const command = JSON.parse(first.out).targets[0].reproduce as string;
    const again = await p.cli(command.split(' ').slice(3));
    expect(again.code).toBe(1);
    expect(again.out).toContain('lib/pack.js:15 not covered');
  });
});
