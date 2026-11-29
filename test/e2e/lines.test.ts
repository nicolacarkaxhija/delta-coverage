import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import { LEGACY, PACK, makeProject, type Tool } from '../support/project';

const TOOLS: Tool[] = ['nyc', 'c8'];

describe.each(TOOLS)('changed lines measured by %s', (tool) => {
  it('A03 passes an edit of a covered line next to uncovered lines', async () => {
    const p = makeProject(tool);
    p.write('lib/pack.js', PACK.replace("'pack of '", "'set of '"));
    p.commit('feat: label');
    await p.test();
    const run = await p.cli([]);
    expect(run.code).toBe(0);
    expect(run.out).toContain('PASS: 1 of 1 changed lines covered');
  });

  it('A04 fails an edit of an uncovered line and names it, whatever the threshold dilution', async () => {
    const p = makeProject(tool);
    p.write('lib/pack.js', PACK.replace("return 'single';", "return 'one';"));
    p.commit('feat: single label');
    await p.test();
    const run = await p.cli(['--threshold', '60']);
    expect(run.code).toBe(1);
    expect(run.out).toContain('lib/pack.js:15 not covered');
    expect(run.out).toContain('FAIL: 0 of 1 changed lines covered');
    expect(run.out).toMatch(
      /Reproduce: npx --no-install delta-coverage check --mode ci --base [0-9a-f]{40} --head [0-9a-f]{40} --threshold 60/,
    );
  });

  it('A05 charges nothing for a deleted blank line in an untested file', async () => {
    const p = makeProject(tool);
    p.write('lib/legacy.js', LEGACY.replace('rate;\n\n', 'rate;\n'));
    p.commit('refactor: tidy');
    await p.test();
    const run = await p.cli([]);
    expect(run.code).toBe(0);
    expect(run.out).toContain('PASS: 0 of 0 changed lines covered');
  });

  it('A06 charges nothing for a pure rename of an untested file', async () => {
    const p = makeProject(tool);
    fs.mkdirSync(path.join(p.dir, 'lib/pricing'));
    p.git('mv', 'lib/legacy.js', 'lib/pricing/legacy.js');
    p.commit('refactor: move');
    await p.test();
    const run = await p.cli([]);
    expect(run.code).toBe(0);
    expect(run.out).toContain('PASS: 0 of 0 changed lines covered');
  });

  it('A07 charges nothing for a reindent of an untested file', async () => {
    const p = makeProject(tool);
    p.write('lib/legacy.js', LEGACY.replace(/^ {2}/gm, '    '));
    p.commit('style: indent');
    await p.test();
    const run = await p.cli([]);
    expect(run.code).toBe(0);
    expect(run.out).toContain('PASS: 0 of 0 changed lines covered');
  });

  it('A08 charges nothing for a comment added to an untested file', async () => {
    const p = makeProject(tool);
    p.write(
      'lib/legacy.js',
      LEGACY.replace('function roundPrice', '/** Rounds to cents. */\nfunction roundPrice'),
    );
    p.commit('docs: comment');
    await p.test();
    const run = await p.cli([]);
    expect(run.code).toBe(0);
    expect(run.out).toContain('PASS: 0 of 0 changed lines covered');
  });

  it('A09 fails a changed line whose branch is never taken, and passes it with branches off', async () => {
    const p = makeProject(tool);
    p.write(
      'lib/pack.js',
      PACK.replace(
        "  if (size > 1) {\n    return 'pack of ' + size;\n  }\n  return 'single';",
        "  return size > 1 ? 'pack of ' + size : 'single';",
      ),
    );
    p.commit('refactor: ternary');
    await p.test();
    const run = await p.cli([]);
    expect(run.code).toBe(1);
    expect(run.out).toMatch(/lib\/pack\.js:12 branch \d of \d not taken/);
    const linesOnly = await p.cli(['--no-branches']);
    expect(linesOnly.code).toBe(0);
  });

  it('A24 judges a file with a non ASCII name', async () => {
    const p = makeProject(tool);
    p.write(
      'lib/préférence.js',
      "'use strict';\nmodule.exports = function () {\n  return 1;\n};\n",
    );
    p.write('test/pref.test.js', "'use strict';\nrequire('../lib/préférence')();\n");
    p.commit('feat: preference');
    await p.test();
    const run = await p.cli([]);
    expect(run.code).toBe(0);
    expect(run.out).toMatch(/PASS: ([1-9]\d*) of \1 changed lines covered/);
  });

  it('A26 gives the same verdict when run from a sub directory', async () => {
    const p = makeProject(tool);
    p.write('lib/pack.js', PACK.replace("return 'single';", "return 'one';"));
    p.commit('feat: single label');
    await p.test();
    const run = await p.cli(['--coverage-dir', '../coverage'], { cwd: path.join(p.dir, 'lib') });
    expect(run.code).toBe(1);
    expect(run.out).toContain('lib/pack.js:15 not covered');
  });
});

describe('changed lines in special cases', () => {
  it('A10 honours istanbul ignore as nyc writes it into the report', async () => {
    const p = makeProject('nyc');
    p.write(
      'lib/pack.js',
      PACK.replace(
        'module.exports',
        '/* istanbul ignore next */\nfunction debugPack(p) {\n  return JSON.stringify(p);\n}\n\nmodule.exports',
      ),
    );
    p.commit('feat: debug helper');
    await p.test();
    const run = await p.cli([]);
    expect(run.code).toBe(0);
  });

  it('A01 reads lcov when the coverage tool writes no JSON, with relative SF paths', async () => {
    const p = makeProject('nyc', ['lcov', 'text']);
    p.write('lib/pack.js', PACK.replace("return 'single';", "return 'one';"));
    p.commit('feat: single label');
    await p.test();
    expect(p.read('coverage/lcov.info')).toContain('SF:lib/pack.js');
    const run = await p.cli([]);
    expect(run.code).toBe(1);
    expect(run.out).toContain('lib/pack.js:15 not covered');
  });

  it('A25 and B05 judge a large generated module without a buffer limit', async () => {
    const p = makeProject('c8');
    const rows = Array.from({ length: 70000 }, (_, i) => `  { id: 'item-${i}', size: ${i % 9} },`);
    p.write('lib/generated.js', `'use strict';\nmodule.exports = [\n${rows.join('\n')}\n];\n`);
    p.write('test/generated.test.js', "'use strict';\nrequire('../lib/generated');\n");
    p.commit('feat: generated table');
    await p.test();
    const run = await p.cli([]);
    expect(run.code).toBe(0);
  });

  it('B04 gives the same verdict from a symlinked path to the repository', async () => {
    const p = makeProject('nyc');
    p.write('lib/pack.js', PACK.replace("return 'single';", "return 'one';"));
    p.commit('feat: single label');
    await p.test();
    const link = `${p.dir}-link`;
    fs.symlinkSync(p.dir, link);
    const run = await p.cli([], { cwd: link });
    expect(run.code).toBe(1);
    expect(run.out).toContain('lib/pack.js:15 not covered');
  });
});
