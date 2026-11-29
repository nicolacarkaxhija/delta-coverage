import { describe, expect, it } from 'vitest';
import { createMeasuredSet } from '@/measure/measured';

describe('createMeasuredSet', () => {
  it('measures files in the report and expects files matching the globs inside the project', () => {
    const classify = createMeasuredSet({
      reported: new Set(['pkg/lib/a.js']),
      projectDir: 'pkg',
      include: ['lib/**'],
      exclude: ['lib/gen/**'],
      extension: ['.js'],
    });
    expect(
      [
        'pkg/lib/a.js',
        'pkg/lib/b.js',
        'pkg/lib/.hidden/c.js',
        'pkg/lib/gen/d.js',
        'pkg/lib/e.html',
        'pkg/test/f.js',
        'other/lib/g.js',
        'pkg/lib/node_modules/h.js',
      ].map(classify),
    ).toEqual([
      'measured',
      'expected',
      'expected',
      'unmeasured',
      'unmeasured',
      'unmeasured',
      'unmeasured',
      'unmeasured',
    ]);
  });

  it('expects nothing beyond the report without include globs, and any extension without an extension list', () => {
    const bare = createMeasuredSet({ reported: new Set(['a.js']), projectDir: '' });
    expect([bare('a.js'), bare('b.js')]).toEqual(['measured', 'unmeasured']);
    const anyExtension = createMeasuredSet({
      reported: new Set(),
      projectDir: '',
      include: ['**'],
    });
    expect(anyExtension('views/page.html')).toBe('expected');
  });
});
