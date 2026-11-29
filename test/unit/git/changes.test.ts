import { describe, expect, it } from 'vitest';
import { collectChanges, ownCommits } from '@/git/changes';
import { fakeGit } from '../../support/fake-git';

const OWN = 'a'.repeat(40);
const MERGE = 'c'.repeat(40);
const FOREIGN = 'f'.repeat(40);
const DIFF_FLAGS =
  'diff -U0 -M --no-color --no-ext-diff --no-textconv --src-prefix=a/ --dst-prefix=b/';

const DIFF = [
  'diff --git a/lib/a.js b/lib/a.js',
  '--- a/lib/a.js',
  '+++ b/lib/a.js',
  '@@ -1,0 +2,3 @@',
  '+own();',
  '+merged();',
  '+resolved();',
  'diff --git a/README.md b/README.md',
  '--- a/README.md',
  '+++ b/README.md',
  '@@ -1 +1 @@',
  '-old',
  '+new',
].join('\n');

const BLAME = [
  `${OWN} 1 2 1`,
  '\town();',
  `${FOREIGN} 1 3 1`,
  '\tmerged();',
  `${MERGE} 4 4 1`,
  '\tresolved();',
].join('\n');

describe('ownCommits', () => {
  it('lists the first parent chain from head back to base', async () => {
    const git = fakeGit({ 'rev-list --first-parent base..head': `${OWN}\n${MERGE}\n` });
    expect([...(await ownCommits(git, 'base', 'head'))]).toEqual([OWN, MERGE]);
  });
});

describe('collectChanges', () => {
  it('keeps the lines traced to own commits, including merge resolutions, and lists files it did not trace', async () => {
    const git = fakeGit({
      'rev-list --first-parent base..head': `${OWN}\n${MERGE}\n`,
      [`${DIFF_FLAGS} -w base head`]: DIFF,
      'blame --porcelain -w -M -C -L 2,4 base..head -- lib/a.js': BLAME,
    });
    const changes = await collectChanges(git, {
      base: 'base',
      head: 'head',
      ignoreWhitespace: true,
      relevant: (file) => file.endsWith('.js'),
    });
    expect([...changes.lines]).toEqual([
      [
        'lib/a.js',
        [
          { line: 2, text: 'own();' },
          { line: 4, text: 'resolved();' },
        ],
      ],
    ]);
    expect(changes.skipped).toEqual(['README.md']);
  });

  it('compares whitespace when asked and drops a file whose lines all come from elsewhere', async () => {
    const git = fakeGit({
      'rev-list --first-parent base..head': `${OWN}\n`,
      [`${DIFF_FLAGS} base head`]: DIFF,
      'blame --porcelain -M -C -L 2,4 base..head -- lib/a.js': [
        `${FOREIGN} 1 2 3`,
        '\tx',
        `${FOREIGN} 2 3`,
        '\ty',
        `${FOREIGN} 3 4`,
        '\tz',
      ].join('\n'),
      'blame --porcelain -M -C -L 1,1 base..head -- README.md': `${FOREIGN} 1 1 1\n\tnew`,
    });
    const changes = await collectChanges(git, {
      base: 'base',
      head: 'head',
      ignoreWhitespace: false,
      relevant: () => true,
    });
    expect(changes.lines.size).toBe(0);
    expect(changes.skipped).toEqual([]);
  });

  it('returns nothing without reading the diff when the range has no commits', async () => {
    const git = fakeGit({ 'rev-list --first-parent head..head': '' });
    const changes = await collectChanges(git, {
      base: 'head',
      head: 'head',
      ignoreWhitespace: true,
      relevant: () => true,
    });
    expect(changes).toEqual({ lines: new Map(), skipped: [] });
    expect(git.calls).toHaveLength(1);
  });
});
