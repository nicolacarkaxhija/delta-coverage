import { describe, expect, it } from 'vitest';
import { readIstanbul } from '@/report/istanbul';

const loc = (line: number) => ({ start: { line, column: 0 }, end: { line, column: 9 } });

describe('readIstanbul', () => {
  it('counts a line by the innermost statement or function entry holding it, and drops ignored ones', () => {
    const range = (a: number, ac: number, b: number, bc: number | null, skip?: boolean) => ({
      start: { line: a, column: ac },
      end: { line: b, column: bc },
      ...(skip ? { skip } : {}),
    });
    const report = {
      '/repo/lib/a.js': {
        path: '/repo/lib/a.js',
        statementMap: {
          0: range(1, 0, 4, 2),
          1: range(2, 4, 2, 20),
          2: range(2, 22, 2, 30),
          3: range(2, 22, 2, 30),
          4: range(6, 2, 6, 12, true),
          5: range(6, 0, 7, 1),
          6: { start: { line: 9 } },
          7: { start: {} },
        },
        s: { 0: 1, 1: 0, 2: 2, 3: 5, 4: 0, 5: 3, 6: 4, 7: 1 },
        fnMap: {
          0: { decl: range(11, 9, 11, 14), loc: range(11, 0, 13, 1) },
          1: { decl: range(3, 10, 3, 11), loc: range(3, 10, 3, 30) },
          2: { loc: range(15, 0, 15, null), skip: true },
          3: {},
        },
        f: { 0: 0, 1: 0, 2: 0 },
      },
    };
    const [file] = readIstanbul(JSON.stringify(report));
    expect(file.path).toBe('/repo/lib/a.js');
    expect([...file.lines]).toEqual([
      [1, 1],
      [2, 5],
      [3, 0],
      [4, 1],
      [7, 3],
      [9, 4],
      [11, 0],
    ]);
  });

  it('puts each branch arm on the lines of its own location, and the arms of an if on its first line', () => {
    const loc = (a: number, b?: number) => ({
      start: { line: a },
      ...(b ? { end: { line: b } } : {}),
    });
    const report = {
      'lib/a.js': {
        statementMap: {},
        s: {},
        branchMap: {
          0: { loc: loc(2, 9), type: 'if', locations: [loc(2, 9), loc(2, 9)] },
          1: { line: 5, type: 'cond-expr', locations: [loc(5), loc(6, 7)] },
          2: { loc: loc(8), type: 'switch', locations: [{ start: {} }, { ...loc(9), skip: true }] },
        },
        b: { 0: [1, 0], 1: [0, 3], 2: [2, 0] },
      },
    };
    const [file] = readIstanbul(JSON.stringify(report));
    expect([...file.branches]).toEqual([
      [
        2,
        [
          { block: '0', index: 0, hits: 1 },
          { block: '0', index: 1, hits: 0 },
        ],
      ],
      [5, [{ block: '1', index: 0, hits: 0 }]],
      [6, [{ block: '1', index: 1, hits: 3 }]],
      [7, [{ block: '1', index: 1, hits: 3 }]],
      [8, [{ block: '2', index: 0, hits: 2 }]],
    ]);
  });

  it('falls back to the key for the path and tolerates missing branch data and counts', () => {
    const [file] = readIstanbul(
      JSON.stringify({
        'lib/b.js': { statementMap: { 0: loc(1) }, s: {}, branchMap: { 0: { line: 1 } } },
      }),
    );
    expect(file.path).toBe('lib/b.js');
    expect([...file.lines]).toEqual([[1, 0]]);
    expect(file.branches.size).toBe(0);
  });

  it('refuses text that is not JSON, JSON that is not a coverage map, and entries without statements', () => {
    expect(() => readIstanbul('{"a":')).toThrow('the coverage report is not valid JSON');
    expect(() => readIstanbul('[]')).toThrow('the coverage report is not an Istanbul coverage map');
    expect(() => readIstanbul('null')).toThrow(
      'the coverage report is not an Istanbul coverage map',
    );
    expect(() => readIstanbul('{"x.js":{"s":{}}}')).toThrow(
      'the coverage report entry for x.js has no statements',
    );
    expect(() => readIstanbul('{"x.js":null}')).toThrow(
      'the coverage report entry for x.js has no statements',
    );
  });

  it('reads an empty map as no files', () => {
    expect(readIstanbul('{}')).toEqual([]);
  });
});
