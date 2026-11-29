import type { GitRunner } from '@/git/runner';

/** A git runner answering from a table keyed by the joined arguments; a missing key fails like git. */
export function fakeGit(answers: Record<string, string>): GitRunner & { calls: string[][] } {
  const calls: string[][] = [];
  return {
    calls,
    async run(args) {
      calls.push(args);
      const key = args.join(' ');
      if (key in answers) return answers[key];
      throw new Error(`git ${args[0]} failed: no answer for ${key}`);
    },
  };
}
