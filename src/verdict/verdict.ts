import type { ChangeSet } from '@/git/changes';
import type { CoverageModel, FileCoverage } from '@/report/model';
import type { Measurement } from '@/measure/measured';
import { isCodeLine } from '@/verdict/code-line';

export type MissingPolicy = 'fail' | 'warn' | 'skip';

export interface VerdictRules {
  threshold: number;
  branches: boolean;
  onMissingCoverage: MissingPolicy;
}

export interface UntakenBranch {
  line: number;
  /** Position of the arm among the arms on its line, from 1. */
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
}

export interface Verdict {
  passed: boolean;
  files: FileVerdict[];
  lines: { covered: number; total: number };
  branches: { taken: number; total: number };
  notMeasured: string[];
  warnings: string[];
}

function meets(part: number, total: number, threshold: number): boolean {
  return part * 100 >= threshold * total;
}

function judgeMeasured(
  file: string,
  changed: number[],
  coverage: FileCoverage,
  branches: boolean,
): FileVerdict {
  const lines = changed.filter((line) => coverage.lines.has(line));
  const uncoveredLines = lines.filter((line) => coverage.lines.get(line) === 0);
  const verdict: FileVerdict = {
    path: file,
    missingFromReport: false,
    lines: { covered: lines.length - uncoveredLines.length, total: lines.length },
    branches: { taken: 0, total: 0 },
    uncoveredLines,
    untakenBranches: [],
  };
  for (const line of branches ? changed : []) {
    const arms = coverage.branches.get(line) ?? [];
    arms.forEach((arm, i) => {
      verdict.branches.total += 1;
      if (arm.hits > 0) verdict.branches.taken += 1;
      else verdict.untakenBranches.push({ line, arm: i + 1, arms: arms.length });
    });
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
  };
  for (const [file, added] of [...changes].sort((x, y) => x[0].localeCompare(y[0]))) {
    const kind = classify(file);
    const code = added.filter((l) => isCodeLine(l.text)).map((l) => l.line);
    let result: FileVerdict;
    if (kind === 'measured') {
      result = judgeMeasured(file, code, model.get(file) as FileCoverage, rules.branches);
    } else if (kind === 'expected' && rules.onMissingCoverage === 'fail') {
      result = judgeMissing(file, code);
    } else {
      if (kind === 'expected' && rules.onMissingCoverage === 'warn') verdict.warnings.push(file);
      else verdict.notMeasured.push(file);
      continue;
    }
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
