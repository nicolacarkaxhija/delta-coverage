import { describe, expect, it } from 'vitest';
import { addBranchHits, addLineHits, emptyFile, mergeInto } from '@/report/model';

describe('emptyFile', () => {
  it('starts without lines or branches', () => {
    expect(emptyFile('a.js')).toEqual({ path: 'a.js', lines: new Map(), branches: new Map() });
  });
});

describe('addLineHits', () => {
  it('adds hits to a line', () => {
    const file = emptyFile('a.js');
    addLineHits(file, 3, 0);
    addLineHits(file, 3, 2);
    expect([...file.lines]).toEqual([[3, 2]]);
  });
});

describe('addBranchHits', () => {
  it('adds hits per arm and keeps arms of different blocks apart', () => {
    const file = emptyFile('a.js');
    addBranchHits(file, 5, '0', 0, 1);
    addBranchHits(file, 5, '0', 1, 0);
    addBranchHits(file, 5, '0', 1, 3);
    addBranchHits(file, 5, '1', 0, 0);
    expect(file.branches.get(5)).toEqual([
      { block: '0', index: 0, hits: 1 },
      { block: '0', index: 1, hits: 3 },
      { block: '1', index: 0, hits: 0 },
    ]);
  });
});

describe('mergeInto', () => {
  it('folds the lines and branches of a second record into the first', () => {
    const first = emptyFile('a.js');
    const second = emptyFile('a.js');
    addLineHits(first, 1, 0);
    addLineHits(second, 1, 4);
    addBranchHits(second, 2, '0', 0, 1);
    mergeInto(first, second);
    expect([...first.lines]).toEqual([[1, 4]]);
    expect(first.branches.get(2)).toEqual([{ block: '0', index: 0, hits: 1 }]);
  });
});
