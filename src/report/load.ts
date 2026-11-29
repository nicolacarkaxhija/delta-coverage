import * as fs from 'fs';
import * as path from 'path';
import { createHash } from 'crypto';
import { cannotJudge } from '@/errors';
import { readIstanbul } from '@/report/istanbul';
import { readLcov } from '@/report/lcov';
import { mergeInto, type CoverageModel, type ReportedFile } from '@/report/model';
import { toRepoPath, type PathContext } from '@/report/paths';

export type ReportFormat = 'istanbul' | 'lcov';

export interface ReportLocation {
  file: string;
  format: ReportFormat;
  /** Says why a different report than the one asked for is read. */
  note?: string;
}

export interface ReportQuery {
  cwd: string;
  coverageDir: string;
  report?: string;
  format: ReportFormat | 'auto';
}

/** Report files looked for in the coverage directory, in this order. */
export const AUTO_DETECT: ReadonlyArray<{ name: string; format: ReportFormat }> = [
  { name: 'coverage-final.json', format: 'istanbul' },
  { name: 'lcov.info', format: 'lcov' },
];

const READERS: Record<ReportFormat, (text: string) => ReportedFile[]> = {
  istanbul: readIstanbul,
  lcov: readLcov,
};

export function sha256(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

function sniff(file: string): ReportFormat {
  if (file.endsWith('.json')) return 'istanbul';
  if (file.endsWith('.info') || file.endsWith('.lcov')) return 'lcov';
  return fs.readFileSync(file, 'utf8').trimStart().startsWith('{') ? 'istanbul' : 'lcov';
}

const JSON_REPORT = 'coverage-final.json';

/** An lcov report gives way to the Istanbul JSON next to it, which keeps statement ranges and branch locations. */
function preferJson(location: ReportLocation): ReportLocation {
  const json = path.join(path.dirname(location.file), JSON_REPORT);
  if (location.format !== 'lcov' || !fs.existsSync(json)) return location;
  return {
    file: json,
    format: 'istanbul',
    note: `Read ${JSON_REPORT} instead of ${path.basename(location.file)}: lcov has no statement ranges or branch locations`,
  };
}

/** Finds the report to read: the named file, or the first auto detected one. */
export function locateReport(query: ReportQuery): ReportLocation {
  if (query.report) {
    const file = path.resolve(query.cwd, query.report);
    if (!fs.existsSync(file))
      throw cannotJudge(`no coverage report at ${query.report}; run the tests with coverage first`);
    return preferJson({ file, format: query.format === 'auto' ? sniff(file) : query.format });
  }
  const dir = path.resolve(query.cwd, query.coverageDir);
  const candidates = AUTO_DETECT.filter(
    (c) => query.format === 'auto' || c.format === query.format,
  );
  for (const candidate of candidates) {
    const file = path.join(dir, candidate.name);
    if (fs.existsSync(file)) return preferJson({ file, format: candidate.format });
  }
  const names = candidates.map((c) => c.name).join(' or ');
  throw cannotJudge(
    `no ${names} in ${query.coverageDir}; run the tests with coverage (json or lcov reporter) first`,
  );
}

export interface LoadedReport {
  model: CoverageModel;
  sha256: string;
  /** Report paths that map outside the repository: how many, and the first. */
  outside: { count: number; example?: string };
}

/** Reads a report into the coverage model, keyed by repository relative path. */
export function loadReport(location: ReportLocation, context: PathContext): LoadedReport {
  const bytes = fs.readFileSync(location.file);
  const files = READERS[location.format](bytes.toString('utf8'));
  if (files.length === 0) throw cannotJudge(`the coverage report ${location.file} lists no files`);
  const model: CoverageModel = new Map();
  const outside: LoadedReport['outside'] = { count: 0 };
  for (const file of files) {
    const key = toRepoPath(file.path, context);
    if (key === null) {
      outside.count += 1;
      outside.example ??= file.path;
      continue;
    }
    const known = model.get(key);
    if (known) mergeInto(known, file);
    else model.set(key, { lines: file.lines, branches: file.branches });
  }
  if (model.size === 0) {
    throw cannotJudge(
      `no file in the coverage report lies inside this repository, for example ${outside.example}; run the tests in this working tree`,
    );
  }
  return { model, sha256: sha256(bytes), outside };
}

/** One line about the report paths that were ignored, if any. */
export function outsideNote(outside: LoadedReport['outside']): string | undefined {
  const { count, example } = outside;
  if (count === 0) return undefined;
  const [noun, verb, was] = count === 1 ? ['path', 'lies', 'was'] : ['paths', 'lie', 'were'];
  return `${count} report ${noun} ${verb} outside this repository and ${was} ignored, for example ${example}`;
}
