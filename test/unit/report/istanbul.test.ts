import { describe, expect, it } from 'vitest';
import { readIstanbul } from '@/report/istanbul';

const loc = (line: number, skip?: boolean) => ({
  start: { line, column: 0 },
  end: { line, column: 9 },
  ...(skip ? { skip } : {}),
});

describe('readIstanbul', () => {
  it('takes the highest count of the statements starting on a line and reads branch arms by their start line', () => {
    const report = {
      '/repo/lib/a.js': {
        path: '/repo/lib/a.js',
        statementMap: { 0: loc(1), 1: loc(1), 2: loc(2), 3: loc(3, true) },
        s: { 0: 0, 1: 2, 2: 0, 3: 0 },
        branchMap: {
          0: { loc: loc(2), type: 'if', locations: [loc(2), loc(4, true)] },
          1: { line: 5, type: 'cond-expr', locations: [loc(5), loc(5)] },
        },
        b: { 0: [1, 0], 1: [0, 3] },
      },
    };
    const [file] = readIstanbul(JSON.stringify(report));
    expect(file.path).toBe('/repo/lib/a.js');
    expect([...file.lines]).toEqual([
      [1, 2],
      [2, 0],
    ]);
    expect(file.branches.get(2)).toEqual([{ block: '0', index: 0, hits: 1 }]);
    expect(file.branches.get(5)).toEqual([
      { block: '1', index: 0, hits: 0 },
      { block: '1', index: 1, hits: 3 },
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
