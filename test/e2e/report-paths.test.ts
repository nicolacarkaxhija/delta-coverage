import { describe, expect, it } from 'vitest';
import { PACK, makeProject } from '../support/project';

const LABEL = PACK.replace("'pack of '", "'set of '");

function moved(extra: Record<string, unknown> = {}, keepOwn = false) {
  const p = makeProject('nyc', ['json']);
  p.write('lib/pack.js', LABEL);
  p.commit('feat: label');
  p.coverage();
  const report = JSON.parse(p.read('coverage/coverage-final.json')) as Record<string, unknown>;
  const shifted = Object.fromEntries(
    Object.entries(report).flatMap(([key, value]) => {
      const elsewhere = key.replace(p.dir, '/elsewhere/shop');
      const entry = { ...(value as object), path: elsewhere };
      return keepOwn
        ? [
            [key, value],
            [elsewhere, entry],
          ]
        : [[elsewhere, entry]];
    }),
  );
  p.write('coverage/coverage-final.json', JSON.stringify({ ...shifted, ...extra }));
  return p;
}

describe('report paths outside the repository', () => {
  it('ST02 cannot judge when no report path lies inside the repository', async () => {
    const p = moved();
    const run = await p.cli(['--no-stamp']);
    expect(run.code).toBe(2);
    expect(run.err).toMatch(
      /^delta-coverage: cannot judge: no file in the coverage report lies inside this repository, for example \/elsewhere\/shop\/lib\/\S+\.js; run the tests in this working tree$/,
    );
  });

  it('says how many report paths it ignored and names one', async () => {
    const p = moved({}, true);
    const run = await p.cli(['--no-stamp']);
    expect(run.code).toBe(0);
    expect(run.out).toMatch(
      /^\d+ report paths lie outside this repository and were ignored, for example \/elsewhere\/shop\/lib\/\S+\.js$/m,
    );
  });
});

describe('the not measured line', () => {
  it('names the first few files and counts the rest, and the JSON lists all of them', async () => {
    const p = makeProject('nyc');
    for (let i = 0; i < 8; i += 1) p.write(`views/p${i}.html`, `<p>${i}</p>\n`);
    p.commit('feat: pages');
    await p.test();
    const run = await p.cli([]);
    expect(run.out).toContain(
      'Not measured: views/p0.html, views/p1.html, views/p2.html, views/p3.html, views/p4.html and 3 more (--json lists all)',
    );
    const json = JSON.parse((await p.cli(['--json'])).out);
    expect(json.targets[0].notMeasured).toHaveLength(8);
  });
});
