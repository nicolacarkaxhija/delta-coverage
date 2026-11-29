import { cannotJudge } from '@/errors';
import { addBranchHits, emptyFile, type ReportedFile } from '@/report/model';

interface Location {
  start: { line: number };
  skip?: boolean;
}

interface IstanbulFile {
  path?: string;
  statementMap: Record<string, Location>;
  s: Record<string, number>;
  branchMap?: Record<string, { loc?: Location; line?: number; locations?: Location[] }>;
  b?: Record<string, number[]>;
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

/**
 * Reads an Istanbul `coverage-final.json`. A line's hit count is the highest
 * count of the statements starting on it, as Istanbul derives lcov lines.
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
    for (const [id, loc] of Object.entries(value.statementMap)) {
      if (loc.skip) continue;
      const line = loc.start.line;
      file.lines.set(line, Math.max(file.lines.get(line) ?? 0, value.s[id] ?? 0));
    }
    for (const [id, meta] of Object.entries(value.branchMap ?? {})) {
      const line = meta.loc?.start.line ?? (meta.line as number);
      (value.b?.[id] ?? []).forEach((hits, index) => {
        if (!meta.locations?.[index]?.skip) addBranchHits(file, line, id, index, hits);
      });
    }
    return file;
  });
}
