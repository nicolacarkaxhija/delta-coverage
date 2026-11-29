import type { GitRunner } from '@/git/runner';

/** The contents of files at a commit, read in one git call; a file git cannot find is left out. */
export async function readSources(
  git: GitRunner,
  commit: string,
  paths: string[],
): Promise<Map<string, string>> {
  const sources = new Map<string, string>();
  if (paths.length === 0) return sources;
  const input = paths.map((p) => `${commit}:${p}\n`).join('');
  const out = Buffer.from(
    await git.run(['cat-file', '--batch'], { input, encoding: 'latin1' }),
    'latin1',
  );
  let at = 0;
  for (const path of paths) {
    const end = out.indexOf(10, at);
    const header = out.subarray(at, end).toString('utf8').split(' ');
    at = end + 1;
    if (!/^[0-9a-f]{40,64}$/.test(header[0])) continue;
    const size = Number(header[2]);
    if (header[1] === 'blob') sources.set(path, out.subarray(at, at + size).toString('utf8'));
    at += size + 1;
  }
  return sources;
}
