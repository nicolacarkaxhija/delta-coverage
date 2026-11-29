import * as path from 'path';
import micromatch from 'micromatch';

/** Where tests usually live, relative to the project directory. */
export const DEFAULT_TESTS = [
  'test/**',
  'tests/**',
  'spec/**',
  '**/__tests__/**',
  '**/*.{test,spec}.*',
];

/** Extensions of files a test run can load: sources, specs and data. */
export const DEFAULT_LOADABLE = [
  '.js',
  '.cjs',
  '.mjs',
  '.jsx',
  '.ts',
  '.cts',
  '.mts',
  '.tsx',
  '.json',
];

export interface LoadableSpec {
  /** Repository relative directory the globs are relative to. */
  projectDir: string;
  include?: string[];
  exclude?: string[];
  tests?: string[];
  extensions?: string[];
}

/** True for a repository relative path that a test run could load: a loadable extension under the measured or the test globs. */
export function createLoadable(spec: LoadableSpec): (file: string) => boolean {
  const { projectDir, include, exclude = [], tests = DEFAULT_TESTS } = spec;
  const extensions = spec.extensions ?? DEFAULT_LOADABLE;
  const options = { dot: true };
  return (file) => {
    const rel = path.posix.relative(projectDir, file);
    if (rel.startsWith('../') || !extensions.includes(path.posix.extname(rel))) return false;
    if (micromatch.isMatch(rel, tests, options)) return true;
    return (
      include !== undefined &&
      micromatch.isMatch(rel, include, options) &&
      !micromatch.isMatch(rel, exclude, options)
    );
  };
}
