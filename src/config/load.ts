import * as fs from 'fs';
import * as path from 'path';
import { createRequire } from 'module';
import { usageError } from '@/errors';
import { validateOptions, type CheckOptions } from '@/config/options';

export interface LoadedConfig {
  source: string;
  values: Partial<CheckOptions>;
}

const PACKAGE_KEY = 'delta-coverage';

/** Names looked for in each directory, in this order. */
export const CONFIG_FILES = [
  '.deltarc.json',
  '.deltarc',
  'delta-coverage.config.js',
  'delta-coverage.config.cjs',
  'package.json',
];

function readJson(file: string): Record<string, unknown> {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
  } catch {
    throw usageError(`${file} is not valid JSON`);
  }
}

function readFile(file: string): Record<string, unknown> | undefined {
  if (file.endsWith('.js') || file.endsWith('.cjs')) {
    return createRequire(file)(file) as Record<string, unknown>;
  }
  const json = readJson(file);
  return path.basename(file) === 'package.json'
    ? (json[PACKAGE_KEY] as Record<string, unknown> | undefined)
    : json;
}

function load(file: string): LoadedConfig | null {
  const raw = readFile(file);
  if (raw === undefined) return null;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
    throw usageError(`${file} must hold an object`);
  return { source: file, values: validateOptions(raw, `in ${file}`) };
}

function directories(from: string, to: string): string[] {
  const dirs = [from];
  let dir = from;
  while (dir !== to && path.dirname(dir) !== dir) {
    dir = path.dirname(dir);
    dirs.push(dir);
  }
  return dirs;
}

/**
 * Loads the config file named explicitly, or the first one found from cwd up
 * to the repository root. Returns null when there is none.
 */
export function loadConfig(cwd: string, repoRoot: string, explicit?: string): LoadedConfig | null {
  if (explicit) {
    const file = path.resolve(cwd, explicit);
    if (!fs.existsSync(file)) throw usageError(`config file ${explicit} does not exist`);
    return load(file) ?? { source: file, values: {} };
  }
  for (const dir of directories(cwd, repoRoot)) {
    if (['.deltarc.yaml', '.deltarc.yml'].some((name) => fs.existsSync(path.join(dir, name)))) {
      throw usageError(`YAML config is not read; move the settings in ${dir} to .deltarc.json`);
    }
    for (const name of CONFIG_FILES) {
      const file = path.join(dir, name);
      const loaded = fs.existsSync(file) ? load(file) : null;
      if (loaded) return loaded;
    }
  }
  return null;
}
