import * as fs from 'fs';
import * as path from 'path';
import { usageError } from '@/errors';
import { readToolConfig } from '@/measure/tool-config';
import type { CheckOptions } from '@/config/options';

export interface Project {
  /** Absolute directory of the project: the source root, or the directory holding the coverage directory. */
  dir: string;
  /** The same directory relative to the repository root, with forward slashes. */
  rel: string;
  /** Spellings of the repository root that may prefix report paths. */
  roots: string[];
}

function posixRelative(from: string, to: string): string {
  return path.relative(from, to).split(path.sep).join('/');
}

/** Where relative report paths and the coverage tool config are read from. */
export function resolveProject(
  cwd: string,
  root: string,
  options: Pick<CheckOptions, 'sourceRoot' | 'coverageDir'>,
): Project {
  const dir = options.sourceRoot
    ? path.resolve(cwd, options.sourceRoot)
    : path.dirname(path.resolve(cwd, options.coverageDir));
  if (!fs.existsSync(dir)) throw usageError(`sourceRoot ${options.sourceRoot} does not exist`);
  const real = fs.realpathSync(root);
  return { dir, rel: posixRelative(real, fs.realpathSync(dir)), roots: [...new Set([root, real])] };
}

export interface MeasuredGlobs {
  /** Where the globs came from, if anywhere. */
  source?: string;
  include?: string[];
  exclude: string[];
  extension?: string[];
}

/** The globs of the files that should be measured: the delta coverage config's, else the coverage tool's. */
export function measuredGlobs(
  project: Project,
  options: Pick<CheckOptions, 'include' | 'exclude'>,
): MeasuredGlobs {
  const tool = options.include ? null : readToolConfig(project.dir);
  return {
    source: options.include ? 'include in the delta coverage config' : tool?.source,
    include: options.include ?? tool?.include,
    exclude: [...(tool?.exclude ?? []), ...(options.exclude ?? [])],
    extension: tool?.extension,
  };
}
