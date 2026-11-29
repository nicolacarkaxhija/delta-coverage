import * as fs from 'fs';
import * as path from 'path';
import { EXIT, exitCodeOf, usageError, toError, type ExitCode } from '@/errors';
import { createGitRunner, repositoryRoot } from '@/git/runner';
import { resolveProject, measuredGlobs } from '@/measure/project';
import { createLoadable } from '@/measure/loadable';
import { loadConfig } from '@/config/load';
import { mergeOptions, validateOptions, type CheckOptions } from '@/config/options';
import { AUTO_DETECT, locateReport } from '@/report/load';
import { createStamp, STAMP_FILE, type Stamp } from '@/stamp/stamp';

export interface StampOptions extends Partial<
  Pick<CheckOptions, 'coverageDir' | 'report' | 'format'>
> {
  cwd?: string;
  config?: string;
  /** Exit status of the test command that wrote the report. */
  exitCode?: number;
  /** True only when the whole suite ran, without filters. */
  complete?: boolean;
}

export interface StampResult {
  status: 'written' | 'cannot-judge' | 'usage-error';
  exitCode: ExitCode;
  file?: string;
  stamp?: Stamp;
  message?: string;
}

function reportFiles(cwd: string, options: CheckOptions): string[] {
  const located = locateReport({ cwd, ...options });
  if (options.report) return [...new Set([path.resolve(cwd, options.report), located.file])];
  const dir = path.dirname(located.file);
  return AUTO_DETECT.map((c) => path.join(dir, c.name)).filter((file) => fs.existsSync(file));
}

async function stamp(input: StampOptions): Promise<StampResult> {
  const { cwd = process.cwd(), config, exitCode, complete = false, ...rest } = input;
  if (!Number.isInteger(exitCode)) {
    throw usageError('stamp needs --exit-code with the exit status of the test command');
  }
  const root = await repositoryRoot(cwd);
  const options = mergeOptions(
    loadConfig(cwd, root, config)?.values ?? {},
    validateOptions(rest, 'in the options'),
  );
  const files = reportFiles(cwd, options);
  const stampDir = path.dirname(files[0]);
  const project = resolveProject(cwd, root, options);
  const globs = measuredGlobs(project, options);
  const loadable = createLoadable({
    projectDir: project.rel,
    include: globs.include,
    exclude: globs.exclude,
    tests: options.tests,
    extensions: options.loadableExtensions,
  });
  const value = await createStamp(createGitRunner(root), {
    repoRoot: root,
    stampDir,
    reportFiles: files,
    testExitCode: exitCode as number,
    complete,
    loadable,
  });
  const file = path.join(stampDir, STAMP_FILE);
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
  return { status: 'written', exitCode: EXIT.pass, file, stamp: value };
}

/** Writes the stamp next to the report after a test run. Never throws. */
export async function writeStamp(input: StampOptions): Promise<StampResult> {
  try {
    return await stamp(input);
  } catch (error) {
    const exitCode = exitCodeOf(error);
    return {
      status: exitCode === EXIT.usage ? 'usage-error' : 'cannot-judge',
      exitCode,
      message: toError(error).message,
    };
  }
}
