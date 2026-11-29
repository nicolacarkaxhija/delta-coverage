import { cannotJudge } from '@/errors';
import {
  addBranchHits,
  addLineHits,
  emptyFile,
  mergeInto,
  type ReportedFile,
} from '@/report/model';

function count(raw: string | undefined, record: string): number {
  const value = raw === '-' ? 0 : Number(raw);
  if (raw === undefined || raw === '' || !Number.isFinite(value)) {
    throw cannotJudge(`the lcov report has a malformed record: ${record}`);
  }
  return value;
}

/** Charges the start line of every function that never ran. */
function applyFunctions(
  file: ReportedFile,
  starts: Map<string, number>,
  hits: Map<string, number>,
) {
  starts.forEach((line, name) => {
    if ((hits.get(name) ?? 0) === 0) file.lines.set(line, 0);
  });
}

/**
 * Reads an lcov tracefile (SF, DA, BRDA, FN and FNDA records; the totals are
 * not needed). A function that never ran makes its start line not covered.
 * Records of the same source file are merged.
 */
export function readLcov(text: string): ReportedFile[] {
  const files = new Map<string, ReportedFile>();
  let current: ReportedFile | null = null;
  let starts = new Map<string, number>();
  let calls = new Map<string, number>();

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const colon = line.indexOf(':');
    const tag = colon < 0 ? line : line.slice(0, colon);
    const fields = line.slice(colon + 1).split(',');
    if (tag === 'SF') {
      current = emptyFile(line.slice(3));
      starts = new Map();
      calls = new Map();
    } else if (tag === 'end_of_record' && current) {
      applyFunctions(current, starts, calls);
      const known = files.get(current.path);
      if (known) mergeInto(known, current);
      else files.set(current.path, current);
      current = null;
    } else if (tag === 'DA' && current) {
      addLineHits(current, count(fields[0], line), count(fields[1], line));
    } else if (tag === 'FN' && current) {
      starts.set(fields[fields.length - 1], count(fields[0], line));
    } else if (tag === 'FNDA' && current) {
      const name = fields.slice(1).join(',');
      calls.set(name, (calls.get(name) ?? 0) + count(fields[0], line));
    } else if (tag === 'BRDA' && current) {
      addBranchHits(
        current,
        count(fields[0], line),
        fields[1],
        Number(fields[2]),
        count(fields[3], line),
      );
    }
  }
  if (current) throw cannotJudge(`the lcov report ends inside the record of ${current.path}`);
  return [...files.values()];
}
