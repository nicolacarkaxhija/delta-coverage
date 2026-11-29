import { describe, expect, it } from 'vitest';
import { makeProject, type Tool } from '../support/project';

const VIEW = `'use strict';

function toView(product) {
  return {
    id: product.id,
    label: product.name
  };
}

function names(items) {
  var out = items.map(function (i) { return i.name; });
  return out;
}

function pick(kind, size) {
  var label = size > 1
    ? 'pack'
    : 'single';
  switch (kind) {
    case 'a':
      return label;
    default:
      return 'none';
  }
}

module.exports = { toView: toView, names: names, pick: pick };
`;

const VIEW_TEST = `'use strict';
var view = require('../lib/view');
view.names([]);
view.pick('a', 2);
`;

interface Edit {
  id: string;
  from: string;
  to: string;
  /** What a report with statement ranges and branch locations finds. */
  precise: string;
  /** What c8 finds from V8 data, or null where V8 records nothing to find. */
  v8: string | null;
}

const EDITS: Edit[] = [
  {
    id: 'LN01 middle line of a multi line return in an uncalled function',
    from: '    label: product.name\n',
    to: '    label: product.name.trim()\n',
    precise: 'lib/view.js:6 not covered',
    v8: 'lib/view.js:6 not covered',
  },
  {
    id: 'LN02 one line callback that never runs',
    from: 'function (i) { return i.name; }',
    to: 'function (i) { return i.name.trim(); }',
    precise: 'lib/view.js:11 not covered',
    v8: null,
  },
  {
    id: 'BR01 alternate line of a multi line ternary, never taken',
    from: "    : 'single';",
    to: "    : 'one';",
    precise: 'lib/view.js:18 branch 2 of 2 not taken',
    v8: 'lib/view.js:18 branch 1 of 1 not taken',
  },
  {
    id: 'BR03 new case, never taken',
    from: "    case 'a':\n",
    to: "    case 'b':\n    case 'a':\n",
    precise: 'lib/view.js:20 branch 1 of 3 not taken',
    v8: 'lib/view.js:20 branch 1 of 1 not taken',
  },
];

function project(tool: Tool, reporters: string[], edit: Edit) {
  const p = makeProject(tool, reporters);
  p.git('checkout', '-q', 'main');
  p.write('lib/view.js', VIEW);
  p.write('test/view.test.js', VIEW_TEST);
  p.commit('feat: view');
  p.git('push', '-q', 'origin', 'main');
  p.git('checkout', '-q', '-B', 'feature/pack', 'origin/main');
  p.write('lib/view.js', VIEW.replace(edit.from, edit.to));
  p.commit('feat: edit view');
  return p;
}

describe.each(EDITS)('$id', (edit) => {
  it.each([
    ['nyc', 'json'],
    ['c8', 'json'],
    ['c8', 'lcov'],
  ] as Array<[Tool, string]>)('is found by %s with the %s report', async (tool, reporter) => {
    const p = project(tool, [reporter], edit);
    await p.test();
    const run = await p.cli([]);
    const expected = tool === 'nyc' ? edit.precise : edit.v8;
    if (expected === null) expect(run.code).toBe(0);
    else expect([run.code, run.out]).toEqual([1, expect.stringContaining(expected)]);
  });

  it('prefers the JSON next to an nyc lcov report and says so', async () => {
    const p = project('nyc', ['json', 'lcov'], edit);
    await p.test();
    const run = await p.cli(['--format', 'lcov']);
    expect(run.out).toContain(
      'Read coverage-final.json instead of lcov.info: lcov has no statement ranges or branch locations',
    );
    expect(run.out).toContain(edit.precise);
  });
});

describe('an nyc lcov report alone', () => {
  it('charges a one line callback through its function record', async () => {
    const p = project('nyc', ['lcov'], EDITS[1]);
    await p.test();
    const run = await p.cli([]);
    expect([run.code, run.out]).toEqual([1, expect.stringContaining('lib/view.js:11 not covered')]);
  });

  it.each([EDITS[0], EDITS[2], EDITS[3]])('names what it cannot judge: $id', async (edit) => {
    const p = project('nyc', ['lcov'], edit);
    await p.test();
    const run = await p.cli([]);
    expect(run.out).toContain(
      '1 changed line not judged: lcov has no statement ranges or branch locations; add the json reporter',
    );
  });
});
