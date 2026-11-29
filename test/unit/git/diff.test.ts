import { describe, expect, it } from 'vitest';
import { parseLog, parseResolutions, unquotePath } from '@/git/diff';

const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
const C = 'c'.repeat(40);

describe('unquotePath', () => {
  it('returns a plain path unchanged', () => {
    expect(unquotePath('b/lib/a.js')).toBe('b/lib/a.js');
  });

  it('decodes octal bytes and named escapes of a quoted path', () => {
    expect(unquotePath('"b/pr\\303\\251f\\303\\251rence.js"')).toBe('b/préférence.js');
    expect(unquotePath('"b/a\\tb\\"c\\\\d"')).toBe('b/a\tb"c\\d');
    expect(unquotePath('"b/odd\\q"')).toBe('b/oddq');
  });
});

describe('parseLog', () => {
  it('reads each commit with its parents and the hunks of each file', () => {
    const log = [
      'stray line before any commit',
      `commit ${A} ${B}`,
      '',
      'diff --git a/lib/a.js b/lib/a.js',
      'index 1..2 100644',
      '--- a/lib/a.js',
      '+++ b/lib/a.js',
      '@@ -3 +3 @@ function a() {',
      "-  return 'x';",
      "+  return 'y';",
      '@@ -10,0 +11,2 @@',
      '+++counter;',
      '+--other;',
      '@@ -20,2 +21,0 @@',
      '-gone();',
      '-gone();',
      '\\ No newline at end of file',
      `commit ${C} ${A} ${B}`,
      '',
      'diff --git a/m.js b/moved/m.js',
      'similarity index 100%',
      'rename from m.js',
      'rename to moved/m.js',
      'diff --git a/bin.png b/bin.png',
      'Binary files a/bin.png and b/bin.png differ',
      'diff --git a/old.js b/old.js',
      'deleted file mode 100644',
      '--- a/old.js',
      '+++ /dev/null',
      '@@ -1 +0,0 @@',
      '-x();',
    ].join('\n');
    expect(parseLog(log)).toEqual([
      {
        sha: A,
        parents: [B],
        files: [
          {
            oldPath: 'lib/a.js',
            newPath: 'lib/a.js',
            hunks: [
              {
                oldStart: 3,
                oldCount: 1,
                newStart: 3,
                newCount: 1,
                removed: ["  return 'x';"],
                added: ["  return 'y';"],
              },
              {
                oldStart: 10,
                oldCount: 0,
                newStart: 11,
                newCount: 2,
                removed: [],
                added: ['++counter;', '--other;'],
              },
              {
                oldStart: 20,
                oldCount: 2,
                newStart: 21,
                newCount: 0,
                removed: ['gone();', 'gone();'],
                added: [],
              },
            ],
          },
        ],
      },
      {
        sha: C,
        parents: [A, B],
        files: [
          { oldPath: 'm.js', newPath: 'moved/m.js', hunks: [] },
          { hunks: [] },
          {
            oldPath: 'old.js',
            newPath: null,
            hunks: [
              { oldStart: 1, oldCount: 1, newStart: 0, newCount: 0, removed: ['x();'], added: [] },
            ],
          },
        ],
      },
    ]);
  });

  it('reads quoted, new and space carrying paths', () => {
    const log = [
      `commit ${A} ${B}`,
      'diff --git "a/caf\\303\\251.js" "b/caf\\303\\251.js"',
      '--- /dev/null',
      '+++ "b/caf\\303\\251.js"',
      '@@ -0,0 +1 @@',
      '+a();',
      'diff --git a/with space.js b/with space.js',
      '--- a/with space.js\t',
      '+++ b/with space.js\t',
      'diff --git a/x b/x',
      '--- x',
      '+++ x',
    ].join('\n');
    expect(parseLog(log)[0].files.map((f) => [f.oldPath, f.newPath])).toEqual([
      [null, 'café.js'],
      ['with space.js', 'with space.js'],
      ['x', 'x'],
    ]);
  });
});

describe('parseResolutions', () => {
  it('keeps the lines a merge wrote against every parent', () => {
    const log = [
      `commit ${C} ${A} ${B}`,
      '',
      'diff --cc lib/a.js',
      'index 1,2..3',
      '--- a/lib/a.js',
      '+++ b/lib/a.js',
      '@@@ -2,1 -2,1 +2,3 @@@',
      '- b',
      ' -B',
      '++X',
      ' +from the second parent',
      '++Y',
      'diff --cc gone.js',
      '--- a/gone.js',
      '+++ /dev/null',
      '@@@ -1,1 -1,1 +1,1 @@@',
      '++ignored',
    ].join('\n');
    expect(parseResolutions(log)).toEqual(new Map([[C, new Map([['lib/a.js', new Set([2, 4])]])]]));
  });
});
