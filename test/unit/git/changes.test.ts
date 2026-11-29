import { describe, expect, it } from 'vitest';
import { collectChanges, type ChangeQuery } from '@/git/changes';
import { createGitRunner } from '@/git/runner';
import { makeRepo, type Repo } from '../../support/repo';

const TEN = Array.from({ length: 10 }, (_, i) => `line${i + 1}();`).join('\n') + '\n';

let repo: Repo;
let base: string;

function setup(): void {
  repo = makeRepo();
  repo.write('a.js', TEN);
  repo.write('notes.md', 'notes\n');
  base = repo.commit('chore: start');
}

async function collect(query: Partial<ChangeQuery> = {}) {
  const changes = await collectChanges(createGitRunner(repo.dir), {
    base,
    head: repo.git('rev-parse', 'HEAD'),
    ignoreWhitespace: true,
    relevant: (file) => file.endsWith('.js'),
    ...query,
  });
  return { lines: Object.fromEntries(changes.lines), skipped: changes.skipped };
}

describe('collectChanges', () => {
  it('returns nothing for an empty range', async () => {
    setup();
    expect(await collect()).toEqual({ lines: {}, skipped: [] });
  });

  it('follows own lines through later edits, renames and deletes, and lists irrelevant files', async () => {
    setup();
    repo.write('a.js', TEN.replace('line2();', 'line2();\nadded();'));
    repo.write('b.js', 'b();\n');
    repo.write('notes.md', 'notes, more\n');
    repo.commit('feat: added');
    repo.write('a.js', `first();\n${repo.read('a.js').replace('line5();\n', '')}`);
    repo.git('mv', 'a.js', 'c.js');
    repo.git('rm', '-q', 'b.js');
    repo.commit('refactor: rename');
    expect(await collect()).toEqual({
      lines: {
        'c.js': [
          { line: 1, text: 'first();' },
          { line: 4, text: 'added();' },
        ],
      },
      skipped: ['notes.md'],
    });
  });

  it('charges whitespace only edits when asked', async () => {
    setup();
    repo.write('a.js', TEN.replace('line3();', '  line3();'));
    repo.commit('style: indent');
    expect((await collect()).lines).toEqual({});
    expect((await collect({ ignoreWhitespace: false })).lines).toEqual({
      'a.js': [{ line: 3, text: '  line3();' }],
    });
  });

  it('charges a merge only for the lines it writes itself', async () => {
    setup();
    repo.git('checkout', '-q', '-b', 'other');
    repo.write('a.js', TEN.replace('line9();', 'theirs();'));
    repo.commit('feat: theirs');
    repo.git('checkout', '-q', 'main');
    repo.write('a.js', TEN.replace('line1();', 'mine();'));
    repo.commit('feat: mine');
    repo.git('merge', '-q', '--no-ff', '--no-commit', 'other');
    repo.write('a.js', repo.read('a.js').replace('line5();', 'resolved();'));
    repo.commit('merge: other');
    expect((await collect()).lines).toEqual({
      'a.js': [
        { line: 1, text: 'mine();' },
        { line: 5, text: 'resolved();' },
      ],
    });
  });

  it('charges a commit that names a revert of an unknown commit', async () => {
    setup();
    repo.write('a.js', `${TEN}restored();\n`);
    repo.commit(`Revert "feat: x"\n\nThis reverts commit ${'e'.repeat(40)}.`);
    expect((await collect()).lines).toEqual({ 'a.js': [{ line: 11, text: 'restored();' }] });
  });
});
