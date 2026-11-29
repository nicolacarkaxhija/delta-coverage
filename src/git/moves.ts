/** Alphanumeric characters a moved block needs, as git's own move detection counts them. */
export const MIN_MOVED_ALNUM = 20;

export type Normalize = (text: string) => string;

/** Lines of one file by line number. */
export type LineTexts = Map<number, string>;

function alnum(texts: string[]): number {
  return texts.reduce((sum, text) => sum + (text.match(/[a-z0-9]/gi)?.length ?? 0), 0);
}

/**
 * Blocks of old code that own commits deleted. A block of added lines that
 * matches a deleted block line for line is a move; each deleted line pays for
 * one added line only, so a copy is never free.
 */
export function createMoveCredit(normalize: Normalize) {
  const runs: Array<{ texts: string[]; used: boolean[] }> = [];
  const index = new Map<string, Array<[number, number]>>();

  function length(run: number, pos: number, added: string[], from: number): number {
    const { texts, used } = runs[run];
    let k = 0;
    while (
      from + k < added.length &&
      pos + k < texts.length &&
      !used[pos + k] &&
      texts[pos + k] === added[from + k]
    ) {
      k += 1;
    }
    return k;
  }

  /** Returns the positions in added (normalized texts) that a deleted block pays for. */
  function consume(added: string[]): number[] {
    const moved: number[] = [];
    let i = 0;
    while (i < added.length) {
      let best: [number, number, number] = [0, 0, 0];
      for (const [run, pos] of index.get(added[i]) ?? []) {
        const k = length(run, pos, added, i);
        if (k > best[2]) best = [run, pos, k];
      }
      const [run, pos, k] = best;
      if (k > 0 && alnum(added.slice(i, i + k)) >= MIN_MOVED_ALNUM) {
        for (let j = 0; j < k; j += 1) {
          runs[run].used[pos + j] = true;
          moved.push(i + j);
        }
        i += k;
      } else {
        i += 1;
      }
    }
    return moved;
  }

  return {
    /** Records one block of consecutive deleted lines. */
    add(texts: string[]): void {
      if (texts.length === 0) return;
      const normalized = texts.map(normalize);
      const run = runs.length;
      runs.push({ texts: normalized, used: normalized.map(() => false) });
      normalized.forEach((text, pos) => {
        const at = index.get(text) ?? [];
        at.push([run, pos]);
        index.set(text, at);
      });
    },

    /** Removes from each file the added lines that a deleted block pays for. */
    settle(files: Map<string, LineTexts>): void {
      for (const lines of files.values()) {
        const numbers = [...lines.keys()].sort((a, b) => a - b);
        let start = 0;
        for (let i = 1; i <= numbers.length; i += 1) {
          if (i < numbers.length && numbers[i] === numbers[i - 1] + 1) continue;
          const block = numbers.slice(start, i);
          const moved = consume(block.map((n) => normalize(lines.get(n) as string)));
          moved.forEach((pos) => lines.delete(block[pos]));
          start = i;
        }
      }
    },
  };
}
