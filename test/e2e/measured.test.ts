import { describe, expect, it } from 'vitest';
import { makeProject } from '../support/project';

describe('the measured set', () => {
  it('A14a ignores a template and docs and names them in one line', async () => {
    const p = makeProject('nyc');
    p.write('views/page.html', '<div class="pack is-new">label</div>\n');
    p.write('README.md', 'Fixture project, renamed.\n');
    p.commit('feat: template');
    await p.test();
    const run = await p.cli([]);
    expect(run.code).toBe(0);
    expect(run.out).toContain('Not measured: README.md, views/page.html');
  });

  it('A14c ignores a source file outside the include globs of the coverage tool', async () => {
    const p = makeProject('c8');
    p.write(
      'server/routes.js',
      "'use strict';\nmodule.exports = function routes() {\n  return ['/'];\n};\n",
    );
    p.commit('feat: route');
    await p.test();
    const run = await p.cli([]);
    expect(run.code).toBe(0);
    expect(run.out).toContain('Not measured: server/routes.js');
  });

  it('counts a file that should be measured but is missing from the report as not covered', async () => {
    const p = makeProject('nyc');
    p.write('.nycrc.json', JSON.stringify({ all: false, include: ['lib/**'], reporter: ['json'] }));
    p.write('lib/extra.js', "'use strict';\n\nmodule.exports = 1;\n");
    p.commit('feat: extra');
    await p.test();
    const run = await p.cli([]);
    expect(run.code).toBe(1);
    expect(run.out).toContain(
      'lib/extra.js: not in the coverage report, so lines 1, 3 count as not covered',
    );
  });

  it('A14b warns, and only warns, about such a file when the policy is warn', async () => {
    const p = makeProject('nyc');
    p.write('.nycrc.json', JSON.stringify({ all: false, include: ['lib/**'], reporter: ['json'] }));
    p.write('lib/extra.js', "'use strict';\nmodule.exports = 1;\n");
    p.commit('feat: extra');
    await p.test();
    const run = await p.cli(['--on-missing-coverage', 'warn']);
    expect(run.code).toBe(0);
    expect(run.out).toContain(
      'Warning: not in the coverage report though they should be: lib/extra.js',
    );
  });

  it('takes include globs from the delta coverage config over the coverage tool config', async () => {
    const p = makeProject('nyc');
    p.write('.deltarc.json', JSON.stringify({ include: ['server/**'] }));
    p.write('server/routes.js', "'use strict';\nmodule.exports = 2;\n");
    p.commit('feat: route');
    await p.test();
    const run = await p.cli(['--json']);
    const result = JSON.parse(run.out);
    expect(run.code).toBe(1);
    expect(result.measuredSet).toBe('include in the delta coverage config');
    expect(result.targets[0].files[0]).toMatchObject({
      path: 'server/routes.js',
      missingFromReport: true,
    });
  });
});
