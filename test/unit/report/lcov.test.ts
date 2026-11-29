import { describe, expect, it } from 'vitest';
import { readLcov } from '@/report/lcov';

describe('readLcov', () => {
  it('reads DA and BRDA records with CRLF endings, Windows paths and merged records', () => {
    const text = [
      'TN:',
      'SF:C:\\repo\\lib\\a.js',
      'FN:1,a',
      'FNDA:1,a',
      'DA:1,1,checksum',
      'DA:2,0',
      'BRDA:2,0,0,1',
      'BRDA:2,0,1,-',
      'LF:2',
      'LH:1',
      'BRF:2',
      'BRH:1',
      'end_of_record',
      'SF:C:\\repo\\lib\\a.js',
      'DA:2,3',
      'end_of_record',
      'SF:lib/b.js',
      'DA:4,0',
      'end_of_record',
      '',
    ].join('\r\n');
    const files = readLcov(text);
    expect(files.map((f) => f.path)).toEqual(['C:\\repo\\lib\\a.js', 'lib/b.js']);
    expect([...files[0].lines]).toEqual([
      [1, 1],
      [2, 3],
    ]);
    expect(files[0].branches.get(2)).toEqual([
      { block: '0', index: 0, hits: 1 },
      { block: '0', index: 1, hits: 0 },
    ]);
  });

  it('makes the start line of a function that never ran not covered', () => {
    const text = [
      'SF:a.js',
      'FN:1,run',
      'FN:4,6,(anonymous_1)',
      'FN:8,never',
      'FNDA:2,run',
      'FNDA:0,(anonymous_1)',
      'DA:1,2',
      'DA:4,2',
      'end_of_record',
    ].join('\n');
    expect([...readLcov(text)[0].lines]).toEqual([
      [1, 2],
      [4, 0],
      [8, 0],
    ]);
  });

  it('ignores records outside a file section', () => {
    expect(readLcov('DA:1,1\nBRDA:1,0,0,1\nend_of_record\n')).toEqual([]);
  });

  it('refuses a malformed record and a report that ends inside a record', () => {
    expect(() => readLcov('SF:a.js\nDA:1\nend_of_record')).toThrow(
      'the lcov report has a malformed record: DA:1',
    );
    expect(() => readLcov('SF:a.js\nDA:1,x\nend_of_record')).toThrow('malformed record: DA:1,x');
    expect(() => readLcov('SF:a.js\nDA:1,')).toThrow('malformed record: DA:1,');
    expect(() => readLcov('SF:a.js\nDA:1,1')).toThrow(
      'the lcov report ends inside the record of a.js',
    );
  });
});
