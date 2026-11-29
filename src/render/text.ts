import type { CheckResult, TargetResult } from '@/check';
import type { FileVerdict } from '@/verdict/verdict';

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

/** Formats line numbers as compact ranges: 3-5, 9. */
export function formatLines(lines: number[]): string {
  return toRanges(lines)
    .map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`))
    .join(', ');
}

function fileLines(file: FileVerdict): string[] {
  if (file.missingFromReport) {
    return [
      `  ${file.path}: not in the coverage report, so lines ${formatLines(file.uncoveredLines)} count as not covered`,
    ];
  }
  const out: string[] = [];
  if (file.uncoveredLines.length > 0)
    out.push(`  ${file.path}:${formatLines(file.uncoveredLines)} not covered`);
  if (file.untakenBranches.length > 0) {
    const where = file.untakenBranches
      .map((b) => `${b.line} branch ${b.arm} of ${b.arms}`)
      .join(', ');
    out.push(`  ${file.path}:${where} not taken`);
  }
  return out;
}

const LISTED = 5;

/** Names the first few items; the JSON output carries the full list. */
function listed(items: string[]): string {
  const head = items.slice(0, LISTED).join(', ');
  return items.length > LISTED
    ? `${head} and ${items.length - LISTED} more (--json lists all)`
    : head;
}

function ratio(part: number, total: number, noun: string): string {
  return `${part} of ${total} ${noun}`;
}

function targetLines(target: TargetResult, threshold: string): string[] {
  const out = [`${target.ref} (${target.head.slice(0, 12)}, base ${target.base.slice(0, 12)})`];
  target.files.forEach((file) => out.push(...fileLines(file)));
  if (target.warnings.length > 0)
    out.push(
      `Warning: not in the coverage report though they should be: ${target.warnings.join(', ')}`,
    );
  if (target.notMeasured.length > 0) out.push(`Not measured: ${listed(target.notMeasured)}`);
  if (target.notJudged > 0)
    out.push(
      `${target.notJudged} changed line${target.notJudged === 1 ? '' : 's'} not judged: lcov has no statement ranges or branch locations; add the json reporter`,
    );
  const branches = ratio(target.branches.taken, target.branches.total, 'branches taken');
  const lines = ratio(target.lines.covered, target.lines.total, 'changed lines covered');
  out.push(`${target.passed ? 'PASS' : 'FAIL'}: ${lines}, ${branches}${threshold}`);
  if (!target.passed) out.push(`Reproduce: ${target.reproduce}`);
  return out;
}

/** Renders a result for a terminal; errors go to the second list (standard error). */
export function renderText(result: CheckResult): { out: string[]; err: string[] } {
  if (result.status === 'cannot-judge')
    return { out: [], err: [`delta-coverage: cannot judge: ${result.message}`] };
  if (result.status === 'usage-error')
    return { out: [], err: [`delta-coverage: ${result.message}; see delta-coverage --help`] };
  const out: string[] = [...(result.notes ?? [])];
  result.skipped.forEach((s) => out.push(`Skipped ${s.ref}: ${s.reason}`));
  if (result.targets.length === 0) out.push('PASS: nothing to judge');
  const threshold = result.threshold ?? 100;
  const suffix = threshold < 100 ? ` (threshold ${threshold})` : '';
  result.targets.forEach((target) => out.push(...targetLines(target, suffix)));
  return { out, err: [] };
}

/** Renders a result for tools: the result without the error object. */
export function renderJson(result: CheckResult): string {
  const rest = { ...result };
  delete rest.error;
  return JSON.stringify(rest, null, 2);
}
