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

/**
 * Reads an lcov tracefile (SF, DA, BRDA records; FN and the totals are not
 * needed). Records of the same source file are merged.
 */
export function readLcov(text: string): ReportedFile[] {
  const files = new Map<string, ReportedFile>();
  let current: ReportedFile | null = null;

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const colon = line.indexOf(':');
    const tag = colon < 0 ? line : line.slice(0, colon);
    const fields = line.slice(colon + 1).split(',');
    if (tag === 'SF') {
      current = emptyFile(line.slice(3));
    } else if (tag === 'end_of_record' && current) {
      const known = files.get(current.path);
      if (known) mergeInto(known, current);
      else files.set(current.path, current);
      current = null;
    } else if (tag === 'DA' && current) {
      addLineHits(current, count(fields[0], line), count(fields[1], line));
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
