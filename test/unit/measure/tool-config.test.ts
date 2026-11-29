import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import { readToolConfig, TOOL_DEFAULTS } from '@/measure/tool-config';
import { tempDir } from '../../support/repo';

function dirWith(files: Record<string, string>): string {
  const dir = tempDir();
  for (const [name, content] of Object.entries(files))
    fs.writeFileSync(path.join(dir, name), content);
  return dir;
}

describe('readToolConfig', () => {
  it('reads include, exclude and extension of an nyc JSON config, as lists or single strings', () => {
    const dir = dirWith({
      '.nycrc': JSON.stringify({ include: 'lib/**', exclude: ['lib/gen/**'], extension: ['.js'] }),
    });
    expect(readToolConfig(dir)).toEqual({
      source: '.nycrc',
      include: ['lib/**'],
      exclude: ['lib/gen/**'],
      extension: ['.js'],
    });
  });

  it('applies the shared defaults to settings the config leaves out', () => {
    const dir = dirWith({ '.c8rc.json': '{"all":true}' });
    expect(readToolConfig(dir)).toEqual({ source: '.c8rc.json', ...TOOL_DEFAULTS });
  });

  it('loads a JavaScript config, also behind a default export', () => {
    const plain = dirWith({ 'nyc.config.js': "module.exports = { include: ['src/**'] };" });
    expect(readToolConfig(plain)?.include).toEqual(['src/**']);
    const wrapped = dirWith({
      'nyc.config.cjs': "module.exports = { default: { include: ['app/**'] } };",
    });
    expect(readToolConfig(wrapped)).toMatchObject({
      source: 'nyc.config.cjs',
      include: ['app/**'],
    });
  });

  it('reads the nyc key, then the c8 key, of package.json and skips a package.json without either', () => {
    expect(
      readToolConfig(dirWith({ 'package.json': '{"nyc":{"include":["a/**"]}}' }))?.source,
    ).toBe('package.json nyc');
    expect(readToolConfig(dirWith({ 'package.json': '{"c8":{"include":["b/**"]}}' }))?.source).toBe(
      'package.json c8',
    );
    expect(readToolConfig(dirWith({ 'package.json': '{"name":"x"}' }))).toBeNull();
    expect(readToolConfig(dirWith({}))).toBeNull();
  });

  it('refuses YAML and malformed JSON with a usage error that says where to set the globs', () => {
    expect(() => readToolConfig(dirWith({ '.nycrc.yml': 'all: true' }))).toThrow(
      '.nycrc.yml is YAML, which is not read',
    );
    expect(() => readToolConfig(dirWith({ '.nycrc': 'all: true' }))).toThrow(
      '.nycrc is not JSON; set include and exclude in the delta coverage config',
    );
  });
});
