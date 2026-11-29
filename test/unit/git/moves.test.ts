import { describe, expect, it } from 'vitest';
import { createMoveCredit, type LineTexts } from '@/git/moves';

const trim = (text: string) => text.trim();
const lines = (entries: Array<[number, string]>): LineTexts => new Map(entries);

describe('createMoveCredit', () => {
  it('frees an added block that matches a deleted block, and only once', () => {
    const credit = createMoveCredit(trim);
    credit.add(['  var cents = Math.round(value);', '  return cents / 100;']);
    credit.add([]);
    const files = new Map([
      [
        'a.js',
        lines([
          [4, 'var cents = Math.round(value);'],
          [5, 'return cents / 100;'],
        ]),
      ],
      [
        'b.js',
        lines([
          [9, 'var cents = Math.round(value);'],
          [10, 'return cents / 100;'],
        ]),
      ],
    ]);
    credit.settle(files);
    expect([...files.get('a.js')!.keys(), ...files.get('b.js')!.keys()]).toEqual([9, 10]);
  });

  it('keeps short blocks and lines that match nothing, and judges blocks split by a gap apart', () => {
    const credit = createMoveCredit(trim);
    credit.add(['x();', 'computeTheTotalPrice(order);', 'renderTheSummaryPanel(order);']);
    const files = new Map([
      [
        'a.js',
        lines([
          [1, 'x();'],
          [3, 'computeTheTotalPrice(order);'],
          [4, 'somethingNew(order);'],
          [6, 'renderTheSummaryPanel(order);'],
        ]),
      ],
    ]);
    credit.settle(files);
    expect([...files.get('a.js')!.keys()]).toEqual([1, 4]);
  });

  it('prefers the longest matching run among several candidates', () => {
    const credit = createMoveCredit(trim);
    credit.add(['}', 'alpha();']);
    credit.add(['}', 'betaGammaDeltaEpsilon();', 'zetaEtaThetaIota();']);
    const files = new Map([
      [
        'a.js',
        lines([
          [1, '}'],
          [2, 'betaGammaDeltaEpsilon();'],
          [3, 'zetaEtaThetaIota();'],
        ]),
      ],
    ]);
    credit.settle(files);
    expect(files.get('a.js')!.size).toBe(0);
  });
});
