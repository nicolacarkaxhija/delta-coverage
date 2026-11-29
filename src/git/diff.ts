/** A line present on the new side of a diff and absent from the old side. */
export interface AddedLine {
  line: number;
  text: string;
}

export interface FileAdditions {
  path: string;
  lines: AddedLine[];
}

const HUNK = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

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

function newSidePath(header: string): string | null {
  const raw = header.slice(4).replace(/\t$/, '');
  if (raw === '/dev/null') return null;
  return unquotePath(raw).replace(/^b\//, '');
}

/**
 * Parses `git diff -U0` output with `a/` and `b/` prefixes into the added
 * lines of each file on the new side. Deleted files and pure renames yield nothing.
 */
export function parseAddedLines(diff: string): FileAdditions[] {
  const files: FileAdditions[] = [];
  let current: FileAdditions | null = null;
  let oldLeft = 0;
  let newLeft = 0;
  let next = 0;

  for (const line of diff.split('\n')) {
    if (oldLeft > 0 || newLeft > 0) {
      if (line.startsWith('+')) {
        current?.lines.push({ line: next, text: line.slice(1) });
        next += 1;
        newLeft -= 1;
      } else if (line.startsWith('-')) {
        oldLeft -= 1;
      }
      continue;
    }
    if (line.startsWith('diff --git ')) {
      current = null;
    } else if (line.startsWith('+++ ')) {
      const path = newSidePath(line);
      current = path === null ? null : { path, lines: [] };
      if (current) files.push(current);
    } else {
      const hunk = HUNK.exec(line);
      if (hunk) {
        oldLeft = hunk[1] === undefined ? 1 : Number(hunk[1]);
        next = Number(hunk[2]);
        newLeft = hunk[3] === undefined ? 1 : Number(hunk[3]);
      }
    }
  }
  return files.filter((file) => file.lines.length > 0);
}
