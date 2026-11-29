import { describe, expect, it } from 'vitest';
import { makeProject, type Tool } from '../support/project';

const SHAPES = `'use strict';

function area(w, h) {
  return w
    * h;
}

function plusOne(value) {
  return value + 1;
}

module.exports = { area: area, plusOne: plusOne };
`;

function project(tool: Tool, reporter: string, from: string, to: string) {
  const p = makeProject(tool, [reporter]);
  p.git('checkout', '-q', 'main');
  p.write('lib/shapes.js', SHAPES);
  p.commit('feat: shapes');
  p.git('push', '-q', 'origin', 'main');
  p.git('checkout', '-q', '-B', 'feature/pack', 'origin/main');
  p.write('lib/shapes.js', SHAPES.replace(from, to));
  p.commit('feat: edit shapes');
  return p;
}

describe.each([
  ['nyc', 'json'],
  ['c8', 'json'],
  ['c8', 'lcov'],
] as Array<[Tool, string]>)(
  'comments in a file measured by %s with the %s report',
  (tool, reporter) => {
    it('LN03 charges a continuation line that starts with an asterisk', async () => {
      const p = project(tool, reporter, '    * h;', '    * h * 2;');
      await p.test();
      const run = await p.cli([]);
      expect([run.code, run.out]).toEqual([
        1,
        expect.stringContaining('lib/shapes.js:5 not covered'),
      ]);
    });

    it('LN04 charges nothing for a block comment without leading asterisks', async () => {
      const p = project(
        tool,
        reporter,
        '  return value + 1;',
        '  /*\n    adds one, see the pricing notes\n  */\n  return value + 1;',
      );
      await p.test();
      const run = await p.cli([]);
      expect([run.code, run.out]).toEqual([0, expect.stringContaining('PASS: 0 of 0')]);
    });

    it('charges code after a block comment closes on the same line', async () => {
      const p = project(
        tool,
        reporter,
        '  return value + 1;',
        '  /* adds one,\n    see the notes */ var one = 1;\n  return value + one;',
      );
      await p.test();
      const run = await p.cli([]);
      expect(run.code).toBe(1);
      expect(run.out).toMatch(/lib\/shapes\.js:\S*10\S* not covered/);
    });
  },
);
