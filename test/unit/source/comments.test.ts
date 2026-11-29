import { describe, expect, it } from 'vitest';
import { codeLines, keepCode } from '@/source/comments';

const lines = (source: string) => [...codeLines(source)].sort((a, b) => a - b);

describe('codeLines', () => {
  it('skips blank lines, line comments and block comments across lines, with or without asterisks', () => {
    const source = [
      'a();', // 1
      '', // 2
      '  // note', // 3
      '/*', // 4
      '  prose without stars', // 5
      ' * starred prose', // 6
      '*/', // 7
      '  * h;', // 8
      '/* one */ b(); /* two */', // 9
      'c(); // trailing', // 10
      '/* opens', // 11
      'closes */ d();', // 12
    ].join('\n');
    expect(lines(source)).toEqual([1, 8, 9, 10, 12]);
  });

  it('never opens a comment inside a string, a template or a regular expression', () => {
    const source = [
      "var a = '/* not a comment';", // 1
      'var b = "// nor this \\" quote";', // 2
      'var c = `line one', // 3
      '/* still template ${ x /* real */ } text', // 4
      'end`;', // 5
      'var d = /\\/*[/*]/.test(s);', // 6
      'return /x/;', // 7
      'var e = f / 2; // division', // 8
      "var g = 'a' / 2; /* after a string */", // 9
      '/* tail */', // 10
      'if (x) { y(); }', // 11
      "var h = 'unterminated", // 12
      '/* comment after it */', // 13
      "var i = 'escaped \\", // 14
      "newline';", // 15
      'var j = word /2/ 1;', // 16
    ].join('\n');
    expect(lines(source)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 14, 15, 16]);
  });

  it('reads a regular expression after a keyword and a character class holding a slash', () => {
    expect(lines('typeof /[/]/ ;\n/* c */')).toEqual([1]);
    expect(lines('a\nb /* c */\n/* d */')).toEqual([1, 2]);
  });
});

describe('keepCode', () => {
  it('keeps the lines that hold code, and every line when the source is unknown', () => {
    const changed = [{ line: 1 }, { line: 2 }];
    expect(keepCode(changed, 'a();\n// note\n')).toEqual([{ line: 1 }]);
    expect(keepCode(changed)).toEqual(changed);
  });
});
