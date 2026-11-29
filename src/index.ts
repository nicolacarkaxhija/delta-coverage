export { runDeltaCheck } from '@/check';
export type { RunOptions, CheckResult, CheckStatus, TargetResult } from '@/check';
export { writeStamp } from '@/stamp/write';
export type { StampOptions, StampResult } from '@/stamp/write';
export type { Stamp } from '@/stamp/stamp';
export type { CheckOptions, Mode, StampPolicy } from '@/config/options';
export type { Verdict, FileVerdict, UntakenBranch, MissingPolicy } from '@/verdict/verdict';
export type { SkippedRef } from '@/git/range';
export { EXIT } from '@/errors';
