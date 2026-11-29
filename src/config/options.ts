import { usageError } from '@/errors';
import type { ReportFormat } from '@/report/load';
import type { MissingPolicy } from '@/verdict/verdict';

export type Mode = 'branch' | 'pre-push' | 'ci';
export type StampPolicy = 'required' | 'optional' | 'ignore';
export type EmptyInputPolicy = 'cannot-judge' | 'pass';

/** Every setting of the check; config files and CLI flags use the same names. */
export interface CheckOptions {
  mode: Mode;
  base?: string;
  head?: string;
  remote: string;
  target?: string;
  targets?: string[];
  coverageDir: string;
  report?: string;
  format: ReportFormat | 'auto';
  sourceRoot?: string;
  threshold: number;
  branches: boolean;
  include?: string[];
  exclude?: string[];
  onMissingCoverage: MissingPolicy;
  stamp?: StampPolicy;
  ignoreWhitespace: boolean;
  testCommand?: string;
  onEmptyInput: EmptyInputPolicy;
  tests?: string[];
  loadableExtensions?: string[];
}

type Kind = 'string' | 'number' | 'boolean' | 'list' | readonly string[];

export const SCHEMA: Readonly<Record<keyof CheckOptions, Kind>> = {
  mode: ['branch', 'pre-push', 'ci'],
  base: 'string',
  head: 'string',
  remote: 'string',
  target: 'string',
  targets: 'list',
  coverageDir: 'string',
  report: 'string',
  format: ['auto', 'istanbul', 'lcov'],
  sourceRoot: 'string',
  threshold: 'number',
  branches: 'boolean',
  include: 'list',
  exclude: 'list',
  onMissingCoverage: ['fail', 'warn', 'skip'],
  stamp: ['required', 'optional', 'ignore'],
  ignoreWhitespace: 'boolean',
  testCommand: 'string',
  onEmptyInput: ['cannot-judge', 'pass'],
  tests: 'list',
  loadableExtensions: 'list',
};

export const DEFAULTS: CheckOptions = {
  mode: 'branch',
  remote: 'origin',
  coverageDir: 'coverage',
  format: 'auto',
  threshold: 100,
  branches: true,
  onMissingCoverage: 'fail',
  ignoreWhitespace: true,
  onEmptyInput: 'cannot-judge',
};

/** Stamp policy when none is set: a pipeline usually makes the report in the same job. */
export const STAMP_BY_MODE: Readonly<Record<Mode, StampPolicy>> = {
  branch: 'required',
  'pre-push': 'required',
  ci: 'optional',
};

function check(key: string, value: unknown, kind: Kind, source: string): unknown {
  const fail = (expected: string) => usageError(`${key} ${source} must be ${expected}`);
  if (Array.isArray(kind)) {
    if (!kind.includes(value as string)) throw fail(`one of ${kind.join(', ')}`);
  } else if (kind === 'list') {
    if (!Array.isArray(value) || value.some((v) => typeof v !== 'string'))
      throw fail('a list of globs');
  } else if (kind === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {
      throw fail('a number from 0 to 100');
    }
  } else if (typeof value !== kind) {
    throw fail(`a ${kind}`);
  }
  return value;
}

/** Validates settings from one source, named like 'in .deltarc.json'; undefined values are dropped, unknown names and wrong types are usage errors. */
export function validateOptions(
  raw: Record<string, unknown>,
  source: string,
): Partial<CheckOptions> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (value === undefined) continue;
    const kind = SCHEMA[key as keyof CheckOptions];
    if (kind === undefined) {
      throw usageError(
        `unknown option ${key} ${source}; known options: ${Object.keys(SCHEMA).join(', ')}`,
      );
    }
    out[key] = check(key, value, kind, source);
  }
  return out as Partial<CheckOptions>;
}

/** Defaults, then the config file, then the flags the user passed. */
export function mergeOptions(
  file: Partial<CheckOptions>,
  flags: Partial<CheckOptions>,
): CheckOptions {
  return { ...DEFAULTS, ...file, ...flags };
}
