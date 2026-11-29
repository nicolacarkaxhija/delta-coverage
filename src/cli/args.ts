import { usageError } from '@/errors';
import { validateOptions, type CheckOptions } from '@/config/options';

export type Command = 'check' | 'stamp' | 'help' | 'version';

export interface ParsedArgs {
  command: Command;
  /** Settings passed as flags; only these override the config file. */
  options: Partial<CheckOptions>;
  config?: string;
  json: boolean;
  debug: boolean;
  exitCode?: number;
  complete: boolean;
}

type FlagKind = 'string' | 'number' | 'integer' | 'boolean' | 'list';

interface Flag {
  key: string;
  kind: FlagKind;
  commands: ReadonlyArray<'check' | 'stamp'>;
}

const BOTH = ['check', 'stamp'] as const;
const CHECK = ['check'] as const;

/** Flags by long name; option keys are the camel case of the name. */
export const FLAGS: Readonly<Record<string, Flag>> = {
  mode: { key: 'mode', kind: 'string', commands: CHECK },
  base: { key: 'base', kind: 'string', commands: CHECK },
  head: { key: 'head', kind: 'string', commands: CHECK },
  remote: { key: 'remote', kind: 'string', commands: CHECK },
  target: { key: 'target', kind: 'string', commands: CHECK },
  targets: { key: 'targets', kind: 'list', commands: CHECK },
  'coverage-dir': { key: 'coverageDir', kind: 'string', commands: BOTH },
  report: { key: 'report', kind: 'string', commands: BOTH },
  format: { key: 'format', kind: 'string', commands: BOTH },
  'source-root': { key: 'sourceRoot', kind: 'string', commands: CHECK },
  threshold: { key: 'threshold', kind: 'number', commands: CHECK },
  branches: { key: 'branches', kind: 'boolean', commands: CHECK },
  include: { key: 'include', kind: 'list', commands: CHECK },
  exclude: { key: 'exclude', kind: 'list', commands: CHECK },
  'on-missing-coverage': { key: 'onMissingCoverage', kind: 'string', commands: CHECK },
  stamp: { key: 'stamp', kind: 'string', commands: CHECK },
  'ignore-whitespace': { key: 'ignoreWhitespace', kind: 'boolean', commands: CHECK },
  'test-command': { key: 'testCommand', kind: 'string', commands: CHECK },
  'on-empty-input': { key: 'onEmptyInput', kind: 'string', commands: CHECK },
  config: { key: 'config', kind: 'string', commands: BOTH },
  json: { key: 'json', kind: 'boolean', commands: BOTH },
  debug: { key: 'debug', kind: 'boolean', commands: BOTH },
  'exit-code': { key: 'exitCode', kind: 'integer', commands: ['stamp'] },
  complete: { key: 'complete', kind: 'boolean', commands: ['stamp'] },
};

const SHORT: Readonly<Record<string, string>> = { '-h': '--help', '-V': '--version' };
const NOT_OPTIONS = new Set(['config', 'json', 'debug', 'exitCode', 'complete']);

function convert(name: string, kind: FlagKind, raw: string): string | number {
  if (kind === 'number' && !/^\d+(\.\d+)?$/.test(raw))
    throw usageError(`--${name} must be a number, got ${raw}`);
  if (kind === 'integer' && !/^-?\d+$/.test(raw))
    throw usageError(`--${name} must be an integer, got ${raw}`);
  return kind === 'string' || kind === 'list' ? raw : Number(raw);
}

/** Parses argv after the program name into a command and its settings. */
export function parseArgs(argv: string[]): ParsedArgs {
  const tokens = argv.map((t) => SHORT[t] ?? t);
  if (tokens.includes('--help'))
    return { command: 'help', options: {}, json: false, debug: false, complete: false };
  if (tokens.includes('--version'))
    return { command: 'version', options: {}, json: false, debug: false, complete: false };

  const command: 'check' | 'stamp' = tokens[0] === 'stamp' ? 'stamp' : 'check';
  if (tokens[0] === 'check' || tokens[0] === 'stamp') tokens.shift();

  const values: Record<string, unknown> = {};
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (!token.startsWith('--')) throw usageError(`unexpected argument ${token}`);
    const [rawName, inline] = token.slice(2).split(/=(.*)/s, 2);
    const negated = rawName.startsWith('no-') && FLAGS[rawName.slice(3)]?.kind === 'boolean';
    const name = negated ? rawName.slice(3) : rawName;
    const flag = rawName === 'no-stamp' ? FLAGS.stamp : FLAGS[name];
    if (!flag || !flag.commands.includes(command))
      throw usageError(`unknown flag --${rawName} for ${command}`);
    if (inline !== undefined && (flag.kind === 'boolean' || rawName === 'no-stamp')) {
      throw usageError(`--${rawName} takes no value`);
    }
    if (rawName === 'no-stamp') {
      values.stamp = 'ignore';
    } else if (flag.kind === 'boolean') {
      values[flag.key] = !negated;
    } else {
      const raw = inline ?? tokens[(i += 1)];
      if (raw === undefined) throw usageError(`--${name} needs a value`);
      const value = convert(name, flag.kind, raw);
      values[flag.key] =
        flag.kind === 'list' ? [...((values[flag.key] as string[]) ?? []), value] : value;
    }
  }

  const options: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(values))
    if (!NOT_OPTIONS.has(key)) options[key] = value;
  return {
    command,
    options: validateOptions(options, 'on the command line'),
    config: values.config as string | undefined,
    json: values.json === true,
    debug: values.debug === true,
    exitCode: values.exitCode as number | undefined,
    complete: values.complete === true,
  };
}
