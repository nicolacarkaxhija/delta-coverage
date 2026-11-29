import { describe, expect, it } from 'vitest';
import { isCodeLine } from '@/verdict/code-line';

describe('isCodeLine', () => {
  it('rejects blank lines and lines holding only a comment', () => {
    expect(
      [
        '',
        '   ',
        '// note',
        '  /** Doc. */',
        '/* a */ /* b */',
        '/*',
        ' * text',
        ' *',
        ' */',
        '*/ ',
        '/* open',
      ].map(isCodeLine),
    ).toEqual(Array(11).fill(false));
  });

  it('accepts lines with code, also around comments', () => {
    expect(['x();', '/* a */ x();', 'x(); // note', '*gen() {', 'a */ b'].map(isCodeLine)).toEqual(
      Array(5).fill(true),
    );
  });
});
