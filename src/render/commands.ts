import type { CheckOptions } from '@/config/options';

const RANGE_KEYS = new Set(['mode', 'base', 'head', 'remote', 'target', 'targets']);

/** Quotes a value for a POSIX shell when it needs it. */
export function shellQuote(value: string): string {
  return /^[\w@%+=:,./-]+$/.test(value) ? value : `'${value.replace(/'/g, `'\\''`)}'`;
}

function kebab(key: string): string {
  return key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
}

/** The flags that reproduce explicitly passed settings, range settings left out. */
export function settingFlags(options: Partial<CheckOptions>): string[] {
  const flags: string[] = [];
  for (const [key, value] of Object.entries(options)) {
    if (RANGE_KEYS.has(key)) continue;
    const name = kebab(key);
    if (typeof value === 'boolean') flags.push(value ? `--${name}` : `--no-${name}`);
    else if (Array.isArray(value)) value.forEach((v) => flags.push(`--${name}`, shellQuote(v)));
    else flags.push(`--${name}`, shellQuote(String(value)));
  }
  return flags;
}

/** The one command that judges the same range again with the same settings, without hook input. */
export function reproduceCommand(
  target: { base: string; head: string },
  options: Partial<CheckOptions>,
  config?: string,
): string {
  return [
    'npx --no-install delta-coverage check --mode ci --base',
    target.base,
    '--head',
    target.head,
    ...settingFlags(options),
    ...(config ? ['--config', shellQuote(config)] : []),
  ].join(' ');
}

/** What to run when the report cannot be trusted. */
export function stampRemedy(testCommand?: string): string {
  const run = testCommand ? `run ${testCommand}` : 'run the tests with coverage';
  return `${run}, then delta-coverage stamp --exit-code <its exit status> --complete`;
}
