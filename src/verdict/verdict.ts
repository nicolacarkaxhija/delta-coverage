import type { ChangeSet } from '@/git/changes';
import type { AddedLine } from '@/git/diff';
import type { CoverageModel, FileCoverage } from '@/report/model';
import type { Measurement } from '@/measure/measured';
import { isCodeLine } from '@/verdict/code-line';

export type MissingPolicy = 'fail' | 'warn' | 'skip';

export interface VerdictRules {
  threshold: number;
  branches: boolean;
  onMissingCoverage: MissingPolicy;
  /** False for a report that records lines by statement start only, such as lcov. */
  statementRanges?: boolean;
}

export interface UntakenBranch {
  /** The first changed line the arm covers. */
  line: number;
  /** Position of the arm in its branch point, from 1. */
  arm: number;
  arms: number;
}

export interface FileVerdict {
  path: string;
  missingFromReport: boolean;
  lines: { covered: number; total: number };
  branches: { taken: number; total: number };
  uncoveredLines: number[];
  untakenBranches: UntakenBranch[];
  /** Changed code lines the report has no record for, when it records statement starts only. */
  notJudgedLines: number[];
}

export interface Verdict {
  passed: boolean;
  files: FileVerdict[];
  lines: { covered: number; total: number };
  branches: { taken: number; total: number };
  notMeasured: string[];
  warnings: string[];
  notJudged: number;
}

function meets(part: number, total: number, threshold: number): boolean {
  return part * 100 >= threshold * total;
}

function armCounts(coverage: FileCoverage): Map<string, number> {
  const counts = new Map<string, number>();
  coverage.branches.forEach((arms) =>
    arms.forEach((arm) =>
      counts.set(arm.block, Math.max(counts.get(arm.block) ?? 0, arm.index + 1)),
    ),
  );
  return counts;
}

function judgeMeasured(
  file: string,
  changed: AddedLine[],
  coverage: FileCoverage,
  rules: VerdictRules,
): FileVerdict {
  const numbers = changed.map((l) => l.line);
  const lines = numbers.filter((line) => coverage.lines.has(line));
  const uncoveredLines = lines.filter((line) => coverage.lines.get(line) === 0);
  const verdict: FileVerdict = {
    path: file,
    missingFromReport: false,
    lines: { covered: lines.length - uncoveredLines.length, total: lines.length },
    branches: { taken: 0, total: 0 },
    uncoveredLines,
    untakenBranches: [],
    notJudgedLines:
      rules.statementRanges === false
        ? changed.filter((l) => !coverage.lines.has(l.line) && /\w/.test(l.text)).map((l) => l.line)
        : [],
  };
  const counts = armCounts(coverage);
  const seen = new Set<string>();
  for (const line of rules.branches ? numbers : []) {
    for (const arm of coverage.branches.get(line) ?? []) {
      const key = `${arm.block}:${arm.index}`;
      if (seen.has(key)) continue;
      seen.add(key);
      verdict.branches.total += 1;
      if (arm.hits > 0) verdict.branches.taken += 1;
      else
        verdict.untakenBranches.push({
          line,
          arm: arm.index + 1,
          arms: counts.get(arm.block) as number,
        });
    }
  }
  return verdict;
}

function judgeMissing(file: string, changed: number[]): FileVerdict {
  return {
    path: file,
    missingFromReport: true,
    lines: { covered: 0, total: changed.length },
    branches: { taken: 0, total: 0 },
    uncoveredLines: changed,
    untakenBranches: [],
    notJudgedLines: [],
  };
}

/**
 * Judges a change set: every changed executable line must be covered and,
 * with branches on, every branch arm on a changed line taken, both at the
 * threshold, compared as counts. Blank and comment only lines never count.
 */
export function judge(
  changes: ChangeSet,
  model: CoverageModel,
  classify: (file: string) => Measurement,
  rules: VerdictRules,
): Verdict {
  const verdict: Verdict = {
    passed: true,
    files: [],
    lines: { covered: 0, total: 0 },
    branches: { taken: 0, total: 0 },
    notMeasured: [],
    warnings: [],
    notJudged: 0,
  };
  for (const [file, added] of [...changes].sort((x, y) => x[0].localeCompare(y[0]))) {
    const kind = classify(file);
    const code = added.filter((l) => isCodeLine(l.text));
    let result: FileVerdict;
    if (kind === 'measured') {
      result = judgeMeasured(file, code, model.get(file) as FileCoverage, rules);
    } else if (kind === 'expected' && rules.onMissingCoverage === 'fail') {
      result = judgeMissing(
        file,
        code.map((l) => l.line),
      );
    } else {
      if (kind === 'expected' && rules.onMissingCoverage === 'warn') verdict.warnings.push(file);
      else verdict.notMeasured.push(file);
      continue;
    }
    verdict.notJudged += result.notJudgedLines.length;
    if (result.lines.total === 0 && result.branches.total === 0) continue;
    verdict.files.push(result);
    verdict.lines.covered += result.lines.covered;
    verdict.lines.total += result.lines.total;
    verdict.branches.taken += result.branches.taken;
    verdict.branches.total += result.branches.total;
  }
  const branchesOk =
    !rules.branches || meets(verdict.branches.taken, verdict.branches.total, rules.threshold);
  verdict.passed = meets(verdict.lines.covered, verdict.lines.total, rules.threshold) && branchesOk;
  return verdict;
}
