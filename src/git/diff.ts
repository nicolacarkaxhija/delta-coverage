/** A line present on the new side of a diff and absent from the old side. */
export interface AddedLine {
  line: number;
  text: string;
}

export interface Hunk {
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  removed: string[];
  added: string[];
}

/** One file of a commit's diff; a path is null for /dev/null and undefined when git named none. */
export interface FileDiff {
  oldPath?: string | null;
  newPath?: string | null;
  hunks: Hunk[];
}

export interface CommitDiff {
  sha: string;
  parents: string[];
  files: FileDiff[];
}

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;
const COMBINED = /^(@{3,}) .* \+(\d+)(?:,\d+)? @{3,}/;

/** Decodes a C style quoted path as git prints it for unusual characters. */
export function unquotePath(raw: string): string {
  if (!raw.startsWith('"')) return raw;
  const bytes: number[] = [];
  const named: Record<string, number> = {
    n: 10,
    t: 9,
    '"': 34,
    '\\': 92,
    a: 7,
    b: 8,
    f: 12,
    r: 13,
    v: 11,
  };
  for (let i = 1; i < raw.length - 1; i += 1) {
    const ch = raw[i];
    if (ch !== '\\') {
      bytes.push(...Buffer.from(ch, 'utf8'));
      continue;
    }
    const next = raw[i + 1];
    if (/[0-7]/.test(next)) {
      bytes.push(parseInt(raw.slice(i + 1, i + 4), 8));
      i += 3;
    } else {
      bytes.push(named[next] ?? next.charCodeAt(0));
      i += 1;
    }
  }
  return Buffer.from(bytes).toString('utf8');
}

function headerPath(raw: string, prefix: string): string | null {
  const value = raw.replace(/\t$/, '');
  if (value === '/dev/null') return null;
  const path = unquotePath(value);
  return path.startsWith(prefix) ? path.slice(prefix.length) : path;
}

/**
 * Parses `git log -p -U0 --format='commit %H %P'` output with `a/` and `b/`
 * prefixes into each commit's file diffs.
 */
export function parseLog(log: string): CommitDiff[] {
  const commits: CommitDiff[] = [];
  let commit: CommitDiff | null = null;
  let file: FileDiff | null = null;
  let hunk: Hunk | null = null;
  for (const line of log.split('\n')) {
    if (hunk) {
      if (line.startsWith('+')) {
        hunk.added.push(line.slice(1));
        continue;
      }
      if (line.startsWith('-')) {
        hunk.removed.push(line.slice(1));
        continue;
      }
      if (line.startsWith('\\')) continue;
      hunk = null;
    }
    if (line.startsWith('commit ')) {
      const [sha, ...parents] = line.slice(7).trim().split(' ');
      commit = { sha, parents, files: [] };
      commits.push(commit);
      file = null;
    } else if (line.startsWith('diff --git ')) {
      file = { hunks: [] };
      commit?.files.push(file);
    } else if (!file) {
      continue;
    } else if (line.startsWith('rename from ')) {
      file.oldPath = unquotePath(line.slice(12));
    } else if (line.startsWith('rename to ')) {
      file.newPath = unquotePath(line.slice(10));
    } else if (line.startsWith('--- ')) {
      file.oldPath = headerPath(line.slice(4), 'a/');
    } else if (line.startsWith('+++ ')) {
      file.newPath = headerPath(line.slice(4), 'b/');
    } else {
      const header = HUNK.exec(line);
      if (header) {
        hunk = {
          oldStart: Number(header[1]),
          oldCount: header[2] === undefined ? 1 : Number(header[2]),
          newStart: Number(header[3]),
          newCount: header[4] === undefined ? 1 : Number(header[4]),
          removed: [],
          added: [],
        };
        file.hunks.push(hunk);
      }
    }
  }
  return commits;
}

/**
 * Parses `git log --cc -U0 --format='commit %H %P'` output of merge commits
 * into the lines each merge wrote itself: new against every parent.
 */
export function parseResolutions(log: string): Map<string, Map<string, Set<number>>> {
  const merges = new Map<string, Map<string, Set<number>>>();
  let files = new Map<string, Set<number>>();
  let path: string | null = null;
  let parents = 0;
  let next = 0;
  let inHunk = false;
  for (const line of log.split('\n')) {
    if (inHunk && /^[ +-]/.test(line)) {
      const columns = line.slice(0, parents);
      if (columns.includes('-')) continue;
      if (path && /^\++$/.test(columns)) {
        const lines = files.get(path) ?? new Set<number>();
        lines.add(next);
        files.set(path, lines);
      }
      next += 1;
      continue;
    }
    inHunk = false;
    if (line.startsWith('commit ')) {
      files = new Map();
      merges.set(line.slice(7).split(' ')[0], files);
    } else if (line.startsWith('+++ ')) {
      path = headerPath(line.slice(4), 'b/');
    } else {
      const header = COMBINED.exec(line);
      if (header) {
        parents = header[1].length - 1;
        next = Number(header[2]);
        inHunk = true;
      }
    }
  }
  return merges;
}
