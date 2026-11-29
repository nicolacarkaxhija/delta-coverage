import * as path from 'path';
import { EXIT, exitCodeOf, cannotJudge, toError, type ExitCode } from '@/errors';
import { createGitRunner, repositoryRoot, type GitRunner } from '@/git/runner';
import {
  resolveBranch,
  resolveCi,
  resolvePrePush,
  type Resolution,
  type SkippedRef,
} from '@/git/range';
import { collectChanges, type ChangeSet } from '@/git/changes';
import { readSources } from '@/git/sources';
import { keepCode } from '@/source/comments';
import { loadConfig } from '@/config/load';
import { mergeOptions, validateOptions, STAMP_BY_MODE, type CheckOptions } from '@/config/options';
import { locateReport, loadReport, outsideNote, type ReportFormat } from '@/report/load';
import { resolveProject, measuredGlobs } from '@/measure/project';
import { createMeasuredSet } from '@/measure/measured';
import { readStamp, verifyStamp, STAMP_FILE } from '@/stamp/stamp';
import { judge, type Verdict } from '@/verdict/verdict';
import { reproduceCommand, stampRemedy } from '@/render/commands';

export interface RunOptions extends Partial<CheckOptions> {
  cwd?: string;
  /** Config file to read instead of searching for one. */
  config?: string;
  /** What git writes to a pre-push hook's standard input; read only in pre-push mode. */
  prePushInput?: string | (() => Promise<string>);
}

export interface TargetResult extends Verdict {
  ref: string;
  base: string;
  head: string;
  reproduce: string;
}

export type CheckStatus = 'pass' | 'fail' | 'cannot-judge' | 'usage-error';

export interface CheckResult {
  status: CheckStatus;
  exitCode: ExitCode;
  message?: string;
  targets: TargetResult[];
  skipped: SkippedRef[];
  report?: { file: string; format: ReportFormat };
  /** Lines about the report that hold for every target. */
  notes?: string[];
  threshold?: number;
  /** Where the globs for files that should be measured came from, if anywhere. */
  measuredSet?: string;
  error?: Error;
}

const NO_INPUT =
  "no pre-push input; the hook runner did not pass git's standard input to the check";

async function resolveTargets(
  git: GitRunner,
  options: CheckOptions,
  input: RunOptions['prePushInput'],
): Promise<Resolution> {
  const settings = { remote: options.remote, target: options.target, targets: options.targets };
  if (options.mode === 'ci') return resolveCi(git, options.base, options.head);
  if (options.mode === 'pre-push') {
    const text = typeof input === 'function' ? await input() : (input as string);
    if (text.trim() === '' && options.onEmptyInput === 'cannot-judge') throw cannotJudge(NO_INPUT);
    return resolvePrePush(git, text, settings);
  }
  return resolveBranch(git, settings);
}

/** Drops changed lines that hold only comments or whitespace in the file at head. */
async function codeOnly(git: GitRunner, head: string, changes: ChangeSet): Promise<ChangeSet> {
  const sources = await readSources(git, head, [...changes.keys()]);
  const kept: ChangeSet = new Map();
  for (const [file, lines] of changes) {
    const left = keepCode(lines, sources.get(file));
    if (left.length > 0) kept.set(file, left);
  }
  return kept;
}

async function check(input: RunOptions): Promise<CheckResult> {
  const { cwd = process.cwd(), config, prePushInput = '', ...rest } = input;
  const flags = validateOptions(rest, 'in the options');
  const root = await repositoryRoot(cwd);
  const git = createGitRunner(root);
  const options = mergeOptions(loadConfig(cwd, root, config)?.values ?? {}, flags);
  const resolution = await resolveTargets(git, options, prePushInput);
  const result: CheckResult = {
    status: 'pass',
    exitCode: EXIT.pass,
    targets: [],
    skipped: resolution.skipped,
    threshold: options.threshold,
  };
  if (resolution.targets.length === 0) return result;

  const location = locateReport({ cwd, ...options });
  result.report = { file: location.file, format: location.format };
  result.notes = location.note ? [location.note] : [];
  const project = resolveProject(cwd, root, options);
  const report = loadReport(location, { roots: project.roots, sourceRoot: project.rel });
  const outside = outsideNote(report.outside);
  if (outside) result.notes.push(outside);

  const policy = options.stamp ?? STAMP_BY_MODE[options.mode];
  if (policy !== 'ignore') {
    const stamp = readStamp(path.join(path.dirname(location.file), STAMP_FILE));
    if (stamp || policy === 'required') {
      verifyStamp(stamp, {
        heads: resolution.targets,
        report: path.basename(location.file),
        reportSha256: report.sha256,
        remedy: stampRemedy(options.testCommand),
      });
    }
  }

  const globs = measuredGlobs(project, options);
  result.measuredSet = globs.source;
  const classify = createMeasuredSet({
    reported: new Set(report.model.keys()),
    projectDir: project.rel,
    ...globs,
  });

  for (const target of resolution.targets) {
    const changes = await collectChanges(git, {
      base: target.base,
      head: target.head,
      ignoreWhitespace: options.ignoreWhitespace,
      relevant: (file) => classify(file) !== 'unmeasured',
    });
    const code = await codeOnly(git, target.head, changes.lines);
    const verdict = judge(code, report.model, classify, {
      ...options,
      statementRanges: location.format === 'istanbul',
    });
    verdict.notMeasured = [...changes.skipped, ...verdict.notMeasured].sort();
    result.targets.push({
      ...target,
      ...verdict,
      reproduce: reproduceCommand(target, flags, config),
    });
  }
  if (result.targets.some((t) => !t.passed)) {
    result.status = 'fail';
    result.exitCode = EXIT.coverageMissing;
  }
  return result;
}

/**
 * Judges whether the changed lines of a commit range are covered. Never
 * throws: errors come back with status cannot-judge (exit 2) or usage-error (exit 3).
 */
export async function runDeltaCheck(input: RunOptions = {}): Promise<CheckResult> {
  try {
    return await check(input);
  } catch (error) {
    const exitCode = exitCodeOf(error);
    const failure = toError(error);
    return {
      status: exitCode === EXIT.usage ? 'usage-error' : 'cannot-judge',
      exitCode,
      message: failure.message,
      targets: [],
      skipped: [],
      error: failure,
    };
  }
}
