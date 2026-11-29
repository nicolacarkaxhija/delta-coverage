const HEADER = /^([0-9a-f]{40}|[0-9a-f]{64}) \d+ (\d+)(?: \d+)?$/;

/** Parses `git blame --porcelain` output into a map from final line number to commit. */
export function parseBlame(porcelain: string): Map<number, string> {
  const lines = new Map<number, string>();
  for (const line of porcelain.split('\n')) {
    const header = HEADER.exec(line);
    if (header) lines.set(Number(header[2]), header[1]);
  }
  return lines;
}

/** Groups sorted line numbers into inclusive `[start, end]` ranges. */
export function toRanges(numbers: number[]): Array<[number, number]> {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  const ranges: Array<[number, number]> = [];
  for (const n of sorted) {
    const last = ranges[ranges.length - 1];
    if (last && n === last[1] + 1) last[1] = n;
    else ranges.push([n, n]);
  }
  return ranges;
}
