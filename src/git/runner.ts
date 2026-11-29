import { spawn } from 'child_process';
import { cannotJudge } from '@/errors';

export interface RunOptions {
  /** Written to git's standard input. */
  input?: string;
  /** How the output is decoded; latin1 keeps one character per byte. */
  encoding?: 'utf8' | 'latin1';
}

/** Runs git with arguments and resolves with its standard output. */
export interface GitRunner {
  run(args: string[], options?: RunOptions): Promise<string>;
}

const FIXED_CONFIG = ['-c', 'core.quotePath=false', '-c', 'color.ui=false'];

/** A runner that spawns git in a directory; output is streamed, so its size is unbounded. */
export function createGitRunner(cwd: string, binary = 'git'): GitRunner {
  return {
    run(args, options = {}) {
      return new Promise((resolve, reject) => {
        const child = spawn(binary, [...FIXED_CONFIG, ...args], { cwd });
        const out: Buffer[] = [];
        const err: Buffer[] = [];
        child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
        child.stderr.on('data', (chunk: Buffer) => err.push(chunk));
        child.on('error', (error) => reject(new Error(`cannot run ${binary}: ${error.message}`)));
        child.on('close', (code) => {
          if (code === 0) {
            resolve(Buffer.concat(out).toString(options.encoding ?? 'utf8'));
            return;
          }
          const detail = Buffer.concat(err).toString('utf8').trim().split('\n')[0];
          reject(new Error(`git ${args[0]} failed: ${detail}`));
        });
        child.stdin.on('error', () => undefined);
        child.stdin.end(options.input);
      });
    },
  };
}

/** The repository root of a directory, as git spells it. */
export async function repositoryRoot(cwd: string): Promise<string> {
  try {
    return (await createGitRunner(cwd).run(['rev-parse', '--show-toplevel'])).trim();
  } catch {
    throw cannotJudge(`${cwd} is not inside a git repository`);
  }
}
