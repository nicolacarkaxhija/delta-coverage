import { describe, expect, it } from 'vitest';
import { parseBlame, toRanges } from '@/git/blame';

const A = 'a'.repeat(40);
const B = 'b'.repeat(64);

describe('parseBlame', () => {
  it('maps each final line to its commit, for both hash lengths', () => {
    const porcelain = [
      `${A} 1 3 2`,
      'author Someone',
      'summary first',
      'filename lib/a.js',
      '\tline three',
      `${A} 2 4`,
      '\tline four',
      `${B} 7 9 1`,
      'boundary',
      'filename lib/a.js',
      `\t${A} 1 1 1 looks like a header but is content`,
    ].join('\n');
    expect([...parseBlame(porcelain)]).toEqual([
      [3, A],
      [4, A],
      [9, B],
    ]);
  });
});

describe('toRanges', () => {
  it('groups unsorted, repeated numbers into inclusive ranges', () => {
    expect(toRanges([9, 3, 4, 5, 3, 12])).toEqual([
      [3, 5],
      [9, 9],
      [12, 12],
    ]);
    expect(toRanges([])).toEqual([]);
  });
});
