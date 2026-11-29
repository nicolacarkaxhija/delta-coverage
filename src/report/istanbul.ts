import { cannotJudge } from '@/errors';
import { addBranchHits, emptyFile, type ReportedFile } from '@/report/model';

interface Position {
  line: number;
  column?: number | null;
}

interface Range {
  start: Position;
  end?: Position;
  skip?: boolean;
}

interface IstanbulFile {
  path?: string;
  statementMap: Record<string, Range>;
  s: Record<string, number>;
  fnMap?: Record<string, { decl?: Range; loc?: Range; skip?: boolean }>;
  f?: Record<string, number>;
  branchMap?: Record<string, { loc?: Range; line?: number; type?: string; locations?: Range[] }>;
  b?: Record<string, number[]>;
}

/** The innermost range seen so far on a line: its size and what it says. */
interface Best {
  lines: number;
  columns: number;
  hits: number;
  skip: boolean;
}

function isFile(value: unknown): value is IstanbulFile {
  const v = value as IstanbulFile;
  return (
    typeof v === 'object' &&
    v !== null &&
    typeof v.statementMap === 'object' &&
    typeof v.s === 'object'
  );
}

function hasLine(range: Range | undefined): range is Range {
  return typeof range?.start?.line === 'number';
}

function lastLine(range: Range): number {
  return typeof range.end?.line === 'number' ? range.end.line : range.start.line;
}

function offer(best: Map<number, Best>, range: Range, hits: number, skip: boolean): void {
  const end = lastLine(range);
  const lines = end - range.start.line;
  const columns = (range.end?.column ?? Number.MAX_SAFE_INTEGER) - (range.start.column ?? 0);
  for (let line = range.start.line; line <= end; line += 1) {
    const known = best.get(line);
    const smaller =
      !known || lines < known.lines || (lines === known.lines && columns < known.columns);
    const same = known && lines === known.lines && columns === known.columns;
    if (smaller) best.set(line, { lines, columns, hits, skip });
    else if (same && hits > known.hits) known.hits = hits;
  }
}

function readLines(file: ReportedFile, value: IstanbulFile): void {
  const best = new Map<number, Best>();
  for (const [id, range] of Object.entries(value.statementMap)) {
    if (hasLine(range)) offer(best, range, value.s[id] ?? 0, range.skip === true);
  }
  for (const [id, fn] of Object.entries(value.fnMap ?? {})) {
    const hits = value.f?.[id] ?? 0;
    const skip = fn.skip === true;
    if (hasLine(fn.decl)) offer(best, fn.decl, hits, skip);
    if (hasLine(fn.loc) && lastLine(fn.loc) === fn.loc.start.line) offer(best, fn.loc, hits, skip);
  }
  for (const [line, found] of [...best].sort((a, b) => a[0] - b[0])) {
    if (!found.skip) file.lines.set(line, found.hits);
  }
}

function readBranches(file: ReportedFile, value: IstanbulFile): void {
  for (const [id, meta] of Object.entries(value.branchMap ?? {})) {
    const first = meta.loc?.start.line ?? (meta.line as number);
    (value.b?.[id] ?? []).forEach((hits, index) => {
      const at = meta.locations?.[index];
      if (at?.skip) return;
      if (meta.type === 'if' || !hasLine(at)) {
        addBranchHits(file, first, id, index, hits);
        return;
      }
      for (let line = at.start.line; line <= lastLine(at); line += 1) {
        addBranchHits(file, line, id, index, hits);
      }
    });
  }
}

/**
 * Reads an Istanbul `coverage-final.json`. A line counts as run when the
 * innermost statement or function entry that holds it ran; a line whose
 * innermost range is ignored is not executable. Each branch arm sits on the
 * lines of its own location, except the arms of an if, which sit on its first line.
 */
export function readIstanbul(text: string): ReportedFile[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw cannotJudge('the coverage report is not valid JSON');
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw cannotJudge('the coverage report is not an Istanbul coverage map');
  }
  return Object.entries(data).map(([key, value]) => {
    if (!isFile(value)) throw cannotJudge(`the coverage report entry for ${key} has no statements`);
    const file = emptyFile(value.path ?? key);
    readLines(file, value);
    readBranches(file, value);
    return file;
  });
}
