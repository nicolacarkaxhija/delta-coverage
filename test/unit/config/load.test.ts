import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it } from 'vitest';
import { CONFIG_FILES, loadConfig } from '@/config/load';
import { tempDir } from '../../support/repo';

function tree(files: Record<string, string>): string {
  const root = tempDir();
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), content);
  }
  return root;
}

describe('loadConfig', () => {
  it('looks for the documented names, in order, from cwd up to the repository root', () => {
    expect(CONFIG_FILES).toEqual([
      '.deltarc.json',
      '.deltarc',
      'delta-coverage.config.js',
      'delta-coverage.config.cjs',
      'package.json',
    ]);
    const root = tree({
      '.deltarc': '{"threshold":90}',
      '.deltarc.json': '{"threshold":80}',
      'pkg/src/x.txt': '',
    });
    expect(loadConfig(path.join(root, 'pkg', 'src'), root)).toEqual({
      source: path.join(root, '.deltarc.json'),
      values: { threshold: 80 },
    });
  });

  it('stops at the repository root and returns null without a config', () => {
    const outer = tree({ '.deltarc.json': '{"threshold":80}', 'repo/x.txt': '' });
    expect(loadConfig(path.join(outer, 'repo'), path.join(outer, 'repo'))).toBeNull();
    expect(loadConfig('/', '/no/such/root')).toBeNull();
  });

  it('reads JavaScript configs and the package.json key, skipping a package.json without it', () => {
    const js = tree({ 'delta-coverage.config.js': 'module.exports = { remote: "upstream" };' });
    expect(loadConfig(js, js)?.values).toEqual({ remote: 'upstream' });
    const pkg = tree({ 'package.json': '{"delta-coverage":{"branches":false}}' });
    expect(loadConfig(pkg, pkg)?.values).toEqual({ branches: false });
    const nested = tree({
      'package.json': '{"name":"root","delta-coverage":{"target":"main"}}',
      'a/package.json': '{"name":"a"}',
    });
    expect(loadConfig(path.join(nested, 'a'), nested)?.values).toEqual({ target: 'main' });
  });

  it('reads an explicit file, even a package.json without the key', () => {
    const root = tree({ 'conf/delta.json': '{"threshold":95}', 'package.json': '{}' });
    expect(loadConfig(root, root, 'conf/delta.json')?.values).toEqual({ threshold: 95 });
    expect(loadConfig(root, root, 'package.json')).toEqual({
      source: path.join(root, 'package.json'),
      values: {},
    });
  });

  it('refuses a missing explicit file, YAML, malformed JSON, a non object and invalid settings', () => {
    expect(() => loadConfig(tree({}), '/', 'nope.json')).toThrow(
      'config file nope.json does not exist',
    );
    const yaml = tree({ '.deltarc.yml': 'threshold: 1' });
    expect(() => loadConfig(yaml, yaml)).toThrow('YAML config is not read; move the settings in');
    const broken = tree({ '.deltarc.json': '{' });
    expect(() => loadConfig(broken, broken)).toThrow('.deltarc.json is not valid JSON');
    const list = tree({ '.deltarc.json': '[]' });
    expect(() => loadConfig(list, list)).toThrow('.deltarc.json must hold an object');
    const nul = tree({ '.deltarc.json': 'null' });
    expect(() => loadConfig(nul, nul)).toThrow('must hold an object');
    const typo = tree({ '.deltarc.json': '{"treshold":90}' });
    expect(() => loadConfig(typo, typo)).toThrow(
      `unknown option treshold in ${path.join(typo, '.deltarc.json')}`,
    );
  });
});
