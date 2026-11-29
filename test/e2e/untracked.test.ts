import { describe, expect, it } from 'vitest';
import { PACK, makeProject } from '../support/project';

const LABEL = PACK.replace("'pack of '", "'set of '");

function labelled() {
  const p = makeProject('nyc');
  p.write('lib/pack.js', LABEL);
  p.commit('feat: label');
  return p;
}

describe('untracked files and the stamp', () => {
  it('ST03 lets untracked files that tests cannot load through', async () => {
    const p = labelled();
    p.write('notes.txt', 'scratch\n');
    p.write('scratch/todo.md', 'later\n');
    p.write('lib/readme.txt', 'about lib\n');
    await p.test();
    const run = await p.cli([]);
    expect([run.code, run.out]).toEqual([0, expect.stringContaining('PASS: 1 of 1')]);
  });

  it.each([
    ['a source file under the measured globs', 'lib/extra.js'],
    ['a data file under the measured globs', 'lib/table.json'],
    ['a spec helper under the test globs', 'test/helper.js'],
  ])('names %s that makes the tree dirty', async (_, file) => {
    const p = labelled();
    p.write(file, 'module.exports = 1;\n');
    await p.test();
    const run = await p.cli([]);
    expect(run.code).toBe(2);
    expect(run.err).toContain(`the report was made with uncommitted changes (untracked: ${file})`);
  });

  it('takes the test globs and the loadable extensions from the config', async () => {
    const p = labelled();
    p.write('.deltarc.json', JSON.stringify({ tests: ['spec/**'], loadableExtensions: ['.js'] }));
    p.git('add', '.deltarc.json');
    p.commit('chore: config');
    p.write('lib/table.json', '{}\n');
    p.write('test/helper.js', 'module.exports = 1;\n');
    await p.test();
    expect((await p.cli([])).code).toBe(0);
    p.write('spec/helper.js', 'module.exports = 1;\n');
    await p.test();
    const run = await p.cli([]);
    expect(run.err).toContain('(untracked: spec/helper.js)');
  });

  it('names the first few untracked files and counts the rest', async () => {
    const p = labelled();
    for (let i = 0; i < 7; i += 1) p.write(`lib/new${i}.js`, 'module.exports = 1;\n');
    await p.test();
    const run = await p.cli([]);
    expect(run.err).toContain(
      '(untracked: lib/new0.js, lib/new1.js, lib/new2.js, lib/new3.js, lib/new4.js and 2 more)',
    );
  });
});
