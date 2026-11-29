import * as path from 'path';
import micromatch from 'micromatch';

/** measured: in the report; expected: absent but should have been measured; unmeasured: out of scope. */
export type Measurement = 'measured' | 'expected' | 'unmeasured';

export interface MeasuredSetSpec {
  reported: ReadonlySet<string>;
  /** Repository relative directory the globs are relative to. */
  projectDir: string;
  include?: string[];
  exclude?: string[];
  extension?: string[];
}

/** Classifies repository relative paths against the report and the include globs. */
export function createMeasuredSet(spec: MeasuredSetSpec): (file: string) => Measurement {
  const { reported, projectDir, include, exclude = [], extension = [] } = spec;
  const options = { dot: true };
  return (file) => {
    if (reported.has(file)) return 'measured';
    if (!include) return 'unmeasured';
    const rel = path.posix.relative(projectDir, file);
    if (rel.startsWith('../') || rel.split('/').includes('node_modules')) return 'unmeasured';
    if (extension.length > 0 && !extension.includes(path.posix.extname(rel))) return 'unmeasured';
    const inScope =
      micromatch.isMatch(rel, include, options) && !micromatch.isMatch(rel, exclude, options);
    return inScope ? 'expected' : 'unmeasured';
  };
}
