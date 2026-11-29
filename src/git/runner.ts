import { spawn } from 'child_process';

/** Runs git with arguments, optionally writing input to its standard input, and resolves with its standard output. */
export interface GitRunner {
  run(args: string[], input?: string): Promise<string>;
}

const FIXED_CONFIG = ['-c', 'core.quotePath=false', '-c', 'color.ui=false'];

/** A runner that spawns git in a directory; output is streamed, so its size is unbounded. */
export function createGitRunner(cwd: string, binary = 'git'): GitRunner {
  return {
    run(args, input) {
      return new Promise((resolve, reject) => {
        const child = spawn(binary, [...FIXED_CONFIG, ...args], { cwd });
        const out: Buffer[] = [];
        const err: Buffer[] = [];
        child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
        child.stderr.on('data', (chunk: Buffer) => err.push(chunk));
        child.on('error', (error) => reject(new Error(`cannot run ${binary}: ${error.message}`)));
        child.on('close', (code) => {
          if (code === 0) {
            resolve(Buffer.concat(out).toString('utf8'));
            return;
          }
          const detail = Buffer.concat(err).toString('utf8').trim().split('\n')[0];
          reject(new Error(`git ${args[0]} failed: ${detail}`));
        });
        child.stdin.on('error', () => undefined);
        child.stdin.end(input);
      });
    },
  };
}
