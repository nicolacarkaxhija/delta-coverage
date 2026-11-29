type State = 'code' | 'line' | 'block' | 'string' | 'template' | 'regex';

const REGEX_AFTER = new Set('(,=:[!&|?{};+-*%<>~^'.split(''));
const REGEX_AFTER_WORD = new Set([
  'return',
  'typeof',
  'case',
  'do',
  'else',
  'in',
  'of',
  'new',
  'delete',
  'void',
  'throw',
  'instanceof',
  'yield',
  'await',
]);

/**
 * Line numbers, from 1, that hold at least one character outside comments in
 * C family syntax. Block comment state carries across lines, and string,
 * template and regular expression contents never open a comment.
 */
export function codeLines(source: string): Set<number> {
  const code = new Set<number>();
  const braces: Array<'brace' | 'template'> = [];
  let state: State = 'code';
  let quote = '';
  let inClass = false;
  let prev = '';
  let word = '';
  let gap = false;
  let line = 1;
  const close = (ch: string) => {
    state = 'code';
    prev = ch;
    word = '';
  };
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === '\n') {
      line += 1;
      if (state === 'line' || state === 'string' || state === 'regex') state = 'code';
      continue;
    }
    if (state === 'line') continue;
    if (state === 'block') {
      if (ch === '*' && next === '/') {
        state = 'code';
        i += 1;
      }
      continue;
    }
    if (/\s/.test(ch) && state === 'code') {
      gap = true;
      continue;
    }
    if (state === 'code' && ch === '/' && (next === '/' || next === '*')) {
      state = next === '/' ? 'line' : 'block';
      i += 1;
      continue;
    }
    code.add(line);
    if (state !== 'code' && ch === '\\') {
      if (next === '\n') line += 1;
      i += 1;
      continue;
    }
    if (state === 'string') {
      if (ch === quote) close(ch);
    } else if (state === 'template') {
      if (ch === '`') close(ch);
      else if (ch === '$' && next === '{') {
        braces.push('template');
        state = 'code';
        i += 1;
      }
    } else if (state === 'regex') {
      if (ch === '[') inClass = true;
      else if (ch === ']') inClass = false;
      else if (ch === '/' && !inClass) close(ch);
    } else {
      if (ch === "'" || ch === '"') {
        state = 'string';
        quote = ch;
      } else if (ch === '`') {
        state = 'template';
      } else if (
        ch === '/' &&
        (prev === '' || REGEX_AFTER.has(prev) || REGEX_AFTER_WORD.has(word))
      ) {
        state = 'regex';
        inClass = false;
      } else if (ch === '{') {
        braces.push('brace');
      } else if (ch === '}' && braces.pop() === 'template') {
        state = 'template';
      }
      word = /[\w$]/.test(ch) ? (/[\w$]/.test(prev) && !gap ? word + ch : ch) : '';
      prev = ch;
      gap = false;
    }
  }
  return code;
}

/** The lines that hold code in the source; all of them when the source is unknown. */
export function keepCode<T extends { line: number }>(lines: T[], source?: string): T[] {
  if (source === undefined) return lines;
  const code = codeLines(source);
  return lines.filter((l) => code.has(l.line));
}
