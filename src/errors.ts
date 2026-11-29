/** Exit codes shared by the CLI and the programmatic API. */
export const EXIT = {
  pass: 0,
  coverageMissing: 1,
  cannotJudge: 2,
  usage: 3,
} as const;

export type ExitCode = (typeof EXIT)[keyof typeof EXIT];

export type ErrorKind = 'usage' | 'cannot-judge';

/** An expected failure with a one line message for the user. */
export class DeltaError extends Error {
  readonly kind: ErrorKind;

  constructor(kind: ErrorKind, message: string) {
    super(message);
    this.name = 'DeltaError';
    this.kind = kind;
  }
}

export function usageError(message: string): DeltaError {
  return new DeltaError('usage', message);
}

export function cannotJudge(message: string): DeltaError {
  return new DeltaError('cannot-judge', message);
}

/** Maps any thrown value to its exit code: usage errors to 3, everything else to 2. */
export function exitCodeOf(error: unknown): ExitCode {
  return error instanceof DeltaError && error.kind === 'usage' ? EXIT.usage : EXIT.cannotJudge;
}

/** Any thrown value as an Error. */
export function toError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value));
}
