import { describe, expect, it } from 'vitest';
import { createLoadable } from '@/measure/loadable';

describe('createLoadable', () => {
  it('takes loadable extensions under the test globs or the measured globs of the project', () => {
    const loadable = createLoadable({
      projectDir: 'pkg',
      include: ['lib/**'],
      exclude: ['lib/gen/**'],
    });
    expect(
      [
        'pkg/lib/a.js',
        'pkg/lib/data.json',
        'pkg/lib/notes.txt',
        'pkg/lib/gen/b.js',
        'pkg/test/helper.js',
        'pkg/src/a.spec.ts',
        'pkg/scratch.js',
        'other/lib/a.js',
      ].map(loadable),
    ).toEqual([true, true, false, false, true, true, false, false]);
  });

  it('takes only the test globs without measured globs, and configured globs and extensions over the defaults', () => {
    expect(createLoadable({ projectDir: '' })('lib/a.js')).toBe(false);
    const custom = createLoadable({ projectDir: '', tests: ['spec/**'], extensions: ['.js'] });
    expect(['spec/a.js', 'spec/a.json', 'test/a.js'].map(custom)).toEqual([true, false, false]);
  });
});
