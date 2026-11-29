import { PassThrough, Readable } from 'stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { main, readAll, run } from '@/cli/main';
import { HELP } from '@/cli/help';
import { runCli } from '../../support/project';
import { makeRepo, tempDir } from '../../support/repo';
import { version as VERSION } from '../../../package.json';

describe('main', () => {
  it('prints help and the version', async () => {
    expect(await runCli(process.cwd(), ['--help'])).toEqual({ code: 0, out: HELP, err: '' });
    expect(await runCli(process.cwd(), ['--version'])).toEqual({ code: 0, out: VERSION, err: '' });
  });

  it('refuses bad flags with exit 3 and one line', async () => {
    expect(await runCli(process.cwd(), ['--nope'])).toEqual({
      code: 3,
      out: '',
      err: 'delta-coverage: unknown flag --nope for check; see delta-coverage --help',
    });
  });

  it('writes a stamp and reports it as text or JSON, and reports a stamp it cannot write', async () => {
    const repo = makeRepo();
    repo.write('coverage/lcov.info', 'SF:a.js\nDA:1,1\nend_of_record\n');
    repo.commit('chore: a');
    const text = await runCli(repo.dir, ['stamp', '--exit-code', '0', '--complete']);
    expect(text.out).toBe(`delta-coverage: stamp written to ${repo.dir}/coverage/delta-stamp.json`);
    const json = await runCli(repo.dir, ['stamp', '--exit-code', '0', '--json']);
    expect(JSON.parse(json.out)).toMatchObject({
      status: 'written',
      exitCode: 0,
      stamp: { complete: false },
    });
    const missing = await runCli(repo.dir, ['stamp', '--complete']);
    expect(missing).toEqual({
      code: 3,
      out: '',
      err: 'delta-coverage: cannot stamp: stamp needs --exit-code with the exit status of the test command',
    });
  });

  it('adds the stack trace of a refusal under --debug', async () => {
    const run = await runCli(tempDir(), ['--debug']);
    expect(run.code).toBe(2);
    expect(run.err).toMatch(
      /^delta-coverage: cannot judge: .* is not inside a git repository\nDeltaError: /,
    );
  });

  it('turns an unexpected exception into exit 2 with one line, and the stack only under --debug', async () => {
    const io = (lines: string[]) => ({
      cwd: process.cwd(),
      out: () => {
        throw new Error('stdout closed');
      },
      err: (line: string) => lines.push(line),
      readStdin: async () => '',
    });
    const quiet: string[] = [];
    expect(await main(['--help'], io(quiet))).toBe(2);
    expect(quiet).toEqual(['delta-coverage: unexpected error: stdout closed']);
    const loud: string[] = [];
    expect(await main(['--help', '--debug'], io(loud))).toBe(2);
    expect(loud[1]).toMatch(/^Error: stdout closed\n\s+at /);
  });
});

describe('readAll', () => {
  it('reads a pipe to its end and nothing from a terminal', async () => {
    expect(await readAll(Readable.from([Buffer.from('a b'), Buffer.from(' c')]))).toBe('a b c');
    expect(await readAll(Object.assign(Readable.from(['x']), { isTTY: true }))).toBe('');
  });

  it('gives up on a pipe that stays silent, keeps what arrived before a stall, and releases the stream', async () => {
    const silent = new PassThrough();
    expect(await readAll(silent, 20)).toBe('');
    expect(silent.destroyed).toBe(true);
    const stalled = new PassThrough();
    stalled.write('partial');
    expect(await readAll(stalled, 20)).toBe('partial');
  });

  it('reports a stream error as no input', async () => {
    const broken = new PassThrough();
    setImmediate(() => broken.destroy(new Error('closed')));
    expect(await readAll(broken, 1000)).toBe('');
  });
});

describe('run', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    process.exitCode = undefined;
  });

  it('runs the process arguments and sets the exit code', async () => {
    const written: string[] = [];
    vi.spyOn(process, 'argv', 'get').mockReturnValue(['node', 'delta-coverage', '--version']);
    vi.spyOn(process.stdout, 'write').mockImplementation(
      (chunk) => written.push(String(chunk)) > 0,
    );
    await run();
    expect([written, process.exitCode]).toEqual([[`${VERSION}\n`], 0]);
  });

  it('writes errors to standard error', async () => {
    const written: string[] = [];
    vi.spyOn(process, 'argv', 'get').mockReturnValue(['node', 'delta-coverage', '--nope']);
    vi.spyOn(process.stderr, 'write').mockImplementation(
      (chunk) => written.push(String(chunk)) > 0,
    );
    await run();
    expect([written.length, process.exitCode]).toEqual([1, 3]);
  });

  it('reads standard input in pre-push mode and refuses empty input', async () => {
    const written: string[] = [];
    vi.spyOn(process, 'cwd').mockReturnValue(makeRepo().dir);
    vi.spyOn(process, 'argv', 'get').mockReturnValue([
      'node',
      'delta-coverage',
      '--mode',
      'pre-push',
    ]);
    vi.spyOn(process, 'stdin', 'get').mockReturnValue(
      Readable.from(['\n']) as unknown as typeof process.stdin,
    );
    vi.spyOn(process.stderr, 'write').mockImplementation(
      (chunk) => written.push(String(chunk)) > 0,
    );
    await run();
    expect([written, process.exitCode]).toEqual([
      [
        "delta-coverage: cannot judge: no pre-push input; the hook runner did not pass git's standard input to the check\n",
      ],
      2,
    ]);
  });
});
