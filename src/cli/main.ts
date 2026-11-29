import * as fs from 'fs';
import * as path from 'path';
import { EXIT, exitCodeOf, toError } from '@/errors';
import { parseArgs } from '@/cli/args';
import { HELP } from '@/cli/help';
import { runDeltaCheck } from '@/check';
import { writeStamp } from '@/stamp/write';
import { renderJson, renderText } from '@/render/text';

export interface CliIO {
  cwd: string;
  out: (line: string) => void;
  err: (line: string) => void;
  /** Reads all of standard input; called only in pre-push mode. */
  readStdin: () => Promise<string>;
}

function version(): string {
  const manifest = path.join(__dirname, '..', '..', 'package.json');
  return (JSON.parse(fs.readFileSync(manifest, 'utf8')) as { version: string }).version;
}

/** Runs one CLI invocation and resolves with its exit code. */
export async function main(argv: string[], io: CliIO): Promise<number> {
  const debug = argv.includes('--debug');
  try {
    const args = parseArgs(argv);
    if (args.command === 'help') {
      io.out(HELP);
      return EXIT.pass;
    }
    if (args.command === 'version') {
      io.out(version());
      return EXIT.pass;
    }
    if (args.command === 'stamp') {
      const stamp = await writeStamp({
        ...args.options,
        cwd: io.cwd,
        config: args.config,
        exitCode: args.exitCode,
        complete: args.complete,
      });
      if (args.json) io.out(JSON.stringify(stamp, null, 2));
      else if (stamp.status === 'written') io.out(`delta-coverage: stamp written to ${stamp.file}`);
      else io.err(`delta-coverage: cannot stamp: ${stamp.message}`);
      return stamp.exitCode;
    }
    const result = await runDeltaCheck({
      ...args.options,
      cwd: io.cwd,
      config: args.config,
      prePushInput: io.readStdin,
    });
    if (args.json) {
      io.out(renderJson(result));
    } else {
      const text = renderText(result);
      text.out.forEach(io.out);
      text.err.forEach(io.err);
    }
    if (debug && result.error) io.err(String(result.error.stack));
    return result.exitCode;
  } catch (error) {
    const failure = toError(error);
    const code = exitCodeOf(error);
    io.err(
      code === EXIT.usage
        ? `delta-coverage: ${failure.message}; see delta-coverage --help`
        : `delta-coverage: unexpected error: ${failure.message}`,
    );
    if (debug) io.err(String(failure.stack));
    return code;
  }
}

/** How long a silent standard input is waited for before it counts as empty. */
export const STDIN_IDLE_MS = 2000;

type Input = NodeJS.ReadableStream & { isTTY?: boolean; destroy?: () => void };

/**
 * Reads a stream to its end. A terminal, an error, or a pipe that stays silent
 * for idleMs yields what arrived so far, and the stream is released.
 */
export function readAll(stream: Input, idleMs = STDIN_IDLE_MS): Promise<string> {
  if (stream.isTTY) return Promise.resolve('');
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let timer: NodeJS.Timeout;
    const finish = () => {
      clearTimeout(timer);
      stream.removeAllListeners('data');
      resolve(Buffer.concat(chunks).toString('utf8'));
    };
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        stream.destroy?.();
        finish();
      }, idleMs);
    };
    stream.on('data', (chunk: Buffer) => {
      chunks.push(Buffer.from(chunk));
      arm();
    });
    stream.on('end', finish);
    stream.on('error', () => {
      chunks.length = 0;
      finish();
    });
    arm();
  });
}

/** Entry point of the bin script. */
export async function run(): Promise<void> {
  process.exitCode = await main(process.argv.slice(2), {
    cwd: process.cwd(),
    out: (line) => process.stdout.write(`${line}\n`),
    err: (line) => process.stderr.write(`${line}\n`),
    readStdin: () => readAll(process.stdin),
  });
}
