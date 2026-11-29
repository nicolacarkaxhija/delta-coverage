import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import { AUTO_DETECT, loadReport, locateReport, outsideNote, sha256 } from '@/report/load';
import { tempDir } from '../../support/repo';

const ISTANBUL = (file: string) =>
  JSON.stringify({
    [file]: { path: file, statementMap: { 0: { start: { line: 1 } } }, s: { 0: 1 } },
  });

function project(files: Record<string, string>): string {
  const dir = tempDir();
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), content);
  }
  return dir;
}

describe('sha256', () => {
  it('hashes text and bytes alike', () => {
    expect(sha256('a')).toBe(sha256(Buffer.from('a')));
    expect(sha256('a')).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('locateReport', () => {
  it('auto detects the Istanbul JSON before lcov, in the documented order', () => {
    const dir = project({ 'coverage/coverage-final.json': '{}', 'coverage/lcov.info': '' });
    expect(AUTO_DETECT.map((c) => c.name)).toEqual(['coverage-final.json', 'lcov.info']);
    expect(locateReport({ cwd: dir, coverageDir: 'coverage', format: 'auto' })).toEqual({
      file: path.join(dir, 'coverage', 'coverage-final.json'),
      format: 'istanbul',
    });
    expect(locateReport({ cwd: dir, coverageDir: 'coverage', format: 'lcov' })).toEqual({
      file: path.join(dir, 'coverage', 'coverage-final.json'),
      format: 'istanbul',
      note: 'Read coverage-final.json instead of lcov.info: lcov has no statement ranges or branch locations',
    });
  });

  it('says what it looked for when no report is there', () => {
    const dir = project({});
    expect(() => locateReport({ cwd: dir, coverageDir: 'coverage', format: 'auto' })).toThrow(
      'no coverage-final.json or lcov.info in coverage; run the tests with coverage (json or lcov reporter) first',
    );
    expect(() => locateReport({ cwd: dir, coverageDir: 'out', format: 'lcov' })).toThrow(
      'no lcov.info in out',
    );
  });

  it('reads a named report, telling its format by extension, then by content, unless the format is given', () => {
    const dir = project({
      'a.json': '{}',
      'b.info': '',
      'c.lcov': '',
      'd.txt': ' {',
      'e.txt': 'SF:x',
    });
    const at = (report: string, format: 'auto' | 'lcov' = 'auto') =>
      locateReport({ cwd: dir, coverageDir: 'coverage', report, format }).format;
    expect([
      at('a.json'),
      at('b.info'),
      at('c.lcov'),
      at('d.txt'),
      at('e.txt'),
      at('a.json', 'lcov'),
    ]).toEqual(['istanbul', 'lcov', 'lcov', 'istanbul', 'lcov', 'lcov']);
    expect(() => at('missing.json')).toThrow(
      'no coverage report at missing.json; run the tests with coverage first',
    );
  });
});

describe('loadReport', () => {
  it('maps report paths into the repository, merges duplicates, drops outsiders and hashes the bytes', () => {
    const lcov =
      'SF:/repo/lib/a.js\nDA:1,0\nend_of_record\nSF:lib/a.js\nDA:1,2\nend_of_record\nSF:/elsewhere/x.js\nDA:1,1\nend_of_record\n';
    const dir = project({ 'lcov.info': lcov });
    const loaded = loadReport(
      { file: path.join(dir, 'lcov.info'), format: 'lcov' },
      { roots: ['/repo'], sourceRoot: '' },
    );
    expect([...loaded.model.keys()]).toEqual(['lib/a.js']);
    expect(loaded.model.get('lib/a.js')?.lines.get(1)).toBe(2);
    expect(loaded.sha256).toBe(sha256(lcov));
  });

  it('reads Istanbul JSON and refuses a report that lists no files', () => {
    const dir = project({ 'final.json': ISTANBUL('/repo/lib/a.js'), 'empty.json': '{}' });
    const context = { roots: ['/repo'], sourceRoot: '' };
    expect([
      ...loadReport(
        { file: path.join(dir, 'final.json'), format: 'istanbul' },
        context,
      ).model.keys(),
    ]).toEqual(['lib/a.js']);
    expect(() =>
      loadReport({ file: path.join(dir, 'empty.json'), format: 'istanbul' }, context),
    ).toThrow('lists no files');
  });
});

describe('outsideNote', () => {
  it('says nothing when every path maps, and counts and names one otherwise', () => {
    expect(outsideNote({ count: 0 })).toBeUndefined();
    expect(outsideNote({ count: 1, example: '/x/a.js' })).toBe(
      '1 report path lies outside this repository and was ignored, for example /x/a.js',
    );
    expect(outsideNote({ count: 3, example: '/x/a.js' })).toBe(
      '3 report paths lie outside this repository and were ignored, for example /x/a.js',
    );
  });
});
