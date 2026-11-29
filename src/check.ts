import * as fs from 'fs';
import * as path from 'path';
import { EXIT, exitCodeOf, cannotJudge, usageError, toError, type ExitCode } from '@/errors';
import { createGitRunner, type GitRunner } from '@/git/runner';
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
import { locateReport, loadReport, type ReportFormat } from '@/report/load';
import { readToolConfig } from '@/measure/tool-config';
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
  report?: { file: string; format: ReportFormat; note?: string };
  threshold?: number;
  /** Where the globs for files that should be measured came from, if anywhere. */
  measuredSet?: string;
  error?: Error;
}

/** The repository root of a directory, as git spells it. */
export async function repositoryRoot(cwd: string): Promise<string> {
  try {
    return (await createGitRunner(cwd).run(['rev-parse', '--show-toplevel'])).trim();
  } catch {
    throw cannotJudge(`${cwd} is not inside a git repository`);
  }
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

function posixRelative(from: string, to: string): string {
  return path.relative(from, to).split(path.sep).join('/');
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
  result.report = location;
  const projectDir = options.sourceRoot
    ? path.resolve(cwd, options.sourceRoot)
    : path.dirname(path.resolve(cwd, options.coverageDir));
  if (!fs.existsSync(projectDir))
    throw usageError(`sourceRoot ${options.sourceRoot} does not exist`);
  const roots = [...new Set([root, fs.realpathSync(root)])];
  const projectRel = posixRelative(fs.realpathSync(root), fs.realpathSync(projectDir));
  const report = loadReport(location, { roots, sourceRoot: projectRel });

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

  const tool = options.include ? null : readToolConfig(projectDir);
  result.measuredSet = options.include ? 'include in the delta coverage config' : tool?.source;
  const classify = createMeasuredSet({
    reported: new Set(report.model.keys()),
    projectDir: projectRel,
    include: options.include ?? tool?.include,
    exclude: [...(tool?.exclude ?? []), ...(options.exclude ?? [])],
    extension: tool?.extension,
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
    result.targets.push({ ...target, ...verdict, reproduce: reproduceCommand(target, flags) });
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
