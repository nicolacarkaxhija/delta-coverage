import { describe, expect, it } from 'vitest';
import { parseAddedLines, unquotePath } from '@/git/diff';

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

describe('parseAddedLines', () => {
  it('reads the new side lines of each hunk, never context or deleted lines', () => {
    const diff = [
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
    ].join('\n');
    expect(parseAddedLines(diff)).toEqual([
      {
        path: 'lib/a.js',
        lines: [
          { line: 3, text: "  return 'y';" },
          { line: 11, text: '++counter;' },
          { line: 12, text: '--other;' },
        ],
      },
    ]);
  });

  it('skips deleted files, pure renames and files without added lines', () => {
    const diff = [
      'diff --git a/old.js b/old.js',
      'deleted file mode 100644',
      '--- a/old.js',
      '+++ /dev/null',
      '@@ -1 +0,0 @@',
      '-x();',
      'diff --git a/m.js b/moved/m.js',
      'similarity index 100%',
      'rename from m.js',
      'rename to moved/m.js',
      'diff --git a/bin.png b/bin.png',
      'Binary files a/bin.png and b/bin.png differ',
    ].join('\n');
    expect(parseAddedLines(diff)).toEqual([]);
  });

  it('reads quoted and space carrying paths', () => {
    const diff = [
      'diff --git "a/caf\\303\\251.js" "b/caf\\303\\251.js"',
      '--- "a/caf\\303\\251.js"',
      '+++ "b/caf\\303\\251.js"',
      '@@ -0,0 +1 @@',
      '+a();',
      'diff --git a/with space.js b/with space.js',
      '--- a/with space.js\t',
      '+++ b/with space.js\t',
      '@@ -1 +1 @@',
      '-b();',
      '+c();',
    ].join('\n');
    expect(parseAddedLines(diff).map((f) => f.path)).toEqual(['café.js', 'with space.js']);
  });
});
