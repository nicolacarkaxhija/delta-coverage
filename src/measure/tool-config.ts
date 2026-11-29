import * as fs from 'fs';
import * as path from 'path';
import { createRequire } from 'module';
import { usageError } from '@/errors';

/** The globs that decide which files a coverage tool should have measured. */
export interface MeasuredGlobs {
  source: string;
  include: string[];
  exclude: string[];
  extension: string[];
}

/** The defaults nyc and c8 share through test-exclude. */
export const TOOL_DEFAULTS = {
  include: ['**'],
  exclude: [
    'coverage/**',
    'packages/*/test{,s}/**',
    '**/*.d.ts',
    'test{,s}/**',
    'test{,-*}.{js,cjs,mjs,ts,tsx,jsx}',
    '**/*{.,-}test.{js,cjs,mjs,ts,tsx,jsx}',
    '**/__tests__/**',
    '**/{ava,babel,nyc}.config.{js,cjs,mjs}',
    '**/jest.config.{js,cjs,mjs,ts}',
    '**/{karma,rollup,webpack}.config.js',
    '**/.{eslint,mocha}rc.{js,cjs}',
  ],
  extension: ['.js', '.cjs', '.mjs', '.ts', '.tsx', '.jsx'],
};

type Loader = (file: string) => unknown;

function parseJson(file: string): unknown {
  const text = fs.readFileSync(file, 'utf8');
  try {
    return JSON.parse(text);
  } catch {
    throw usageError(
      `${path.basename(file)} is not JSON; set include and exclude in the delta coverage config`,
    );
  }
}

function loadModule(file: string): unknown {
  return createRequire(file)(file);
}

function packageKey(key: string): Loader {
  return (file) => (parseJson(file) as Record<string, unknown>)[key];
}

/** Files read in this order; the first one present (with the key, for package.json) wins. */
const CANDIDATES: ReadonlyArray<{ name: string; source: string; load: Loader }> = [
  { name: '.nycrc', source: '.nycrc', load: parseJson },
  { name: '.nycrc.json', source: '.nycrc.json', load: parseJson },
  { name: 'nyc.config.js', source: 'nyc.config.js', load: loadModule },
  { name: 'nyc.config.cjs', source: 'nyc.config.cjs', load: loadModule },
  { name: '.c8rc', source: '.c8rc', load: parseJson },
  { name: '.c8rc.json', source: '.c8rc.json', load: parseJson },
  { name: 'package.json', source: 'package.json nyc', load: packageKey('nyc') },
  { name: 'package.json', source: 'package.json c8', load: packageKey('c8') },
];

const YAML = ['.nycrc.yml', '.nycrc.yaml'];

function list(value: unknown, fallback: string[]): string[] {
  if (typeof value === 'string') return [value];
  return Array.isArray(value) ? value.map(String) : fallback;
}

/** Reads the include, exclude and extension settings of an nyc or c8 config in a project directory. */
export function readToolConfig(projectDir: string): MeasuredGlobs | null {
  const yaml = YAML.find((name) => fs.existsSync(path.join(projectDir, name)));
  if (yaml)
    throw usageError(
      `${yaml} is YAML, which is not read; set include and exclude in the delta coverage config`,
    );
  for (const candidate of CANDIDATES) {
    const file = path.join(projectDir, candidate.name);
    if (!fs.existsSync(file)) continue;
    const raw = candidate.load(file) as Record<string, unknown> | undefined;
    if (!raw) continue;
    const config = (raw as { default?: Record<string, unknown> }).default ?? raw;
    return {
      source: candidate.source,
      include: list(config.include, TOOL_DEFAULTS.include),
      exclude: list(config.exclude, TOOL_DEFAULTS.exclude),
      extension: list(config.extension, TOOL_DEFAULTS.extension),
    };
  }
  return null;
}
