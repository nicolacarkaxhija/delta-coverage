import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { main } from '@/cli/main';
import { makeRepo, publishMain, type Repo } from './repo';

export type Tool = 'nyc' | 'c8';

const BIN = path.resolve(__dirname, '..', '..', 'node_modules', '.bin');

export const PACK = `'use strict';

function isPack(item) {
  if (!item) {
    return false;
  }
  return item.type === 'pack';
}

function packLabel(item) {
  var size = item.size;
  if (size > 1) {
    return 'pack of ' + size;
  }
  return 'single';
}

module.exports = { isPack: isPack, packLabel: packLabel };
`;

export const LEGACY = `'use strict';

function netPrice(gross, rate) {
  var factor = 1 + rate;

  return gross / factor;
}

function roundPrice(value) {
  var cents = Math.round(value * 100);
  return cents / 100;
}

module.exports = { netPrice: netPrice, roundPrice: roundPrice };
`;

const RUNNER = `'use strict';
var fs = require('fs');
var path = require('path');
var filter = process.argv[2] || '';
fs.readdirSync(__dirname)
  .filter(function (f) { return /\\.test\\.js$/.test(f) && f.indexOf(filter) !== -1; })
  .sort()
  .forEach(function (f) { require(path.join(__dirname, f)); });
`;

export const PACK_TEST = `'use strict';
var assert = require('assert');
var pack = require('../lib/pack');
assert.strictEqual(pack.isPack(null), false);
assert.strictEqual(pack.isPack({ type: 'pack' }), true);
assert.strictEqual(typeof pack.packLabel({ size: 2 }), 'string');
`;

export interface Project extends Repo {
  tool: Tool;
  /** Runs the tests under the coverage tool; resolves with the test exit status. */
  coverage: (filter?: string) => number;
  /** Runs the CLI in process. */
  cli: (args: string[], options?: { stdin?: string; cwd?: string }) => Promise<CliRun>;
  /** Runs the tests and stamps a complete run with their exit status. */
  test: () => Promise<number>;
}

export interface CliRun {
  code: number;
  out: string;
  err: string;
}

/** Runs the CLI in process against a directory. */
export async function runCli(cwd: string, args: string[], stdin = ''): Promise<CliRun> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(args, {
    cwd,
    out: (line) => out.push(line),
    err: (line) => err.push(line),
    readStdin: async () => stdin,
  });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

function toolConfig(tool: Tool, reporters: string[]): [string, string] {
  const config = { all: true, include: ['lib/**'], reporter: reporters };
  return [tool === 'nyc' ? '.nycrc.json' : '.c8rc.json', `${JSON.stringify(config, null, 2)}\n`];
}

/**
 * A small project on branch feature/pack, forked from a published main:
 * a tested module, an untested legacy module, a template, a readme, and a
 * test runner measured by nyc or c8.
 */
export function makeProject(tool: Tool, reporters = ['json', 'lcov']): Project {
  const repo = makeRepo();
  repo.write('.gitignore', 'coverage/\n.nyc_output/\n');
  repo.write(...toolConfig(tool, reporters));
  repo.write('lib/pack.js', PACK);
  repo.write('lib/legacy.js', LEGACY);
  repo.write(
    'server/routes.js',
    "'use strict';\nmodule.exports = function routes() { return []; };\n",
  );
  repo.write('views/page.html', '<div class="pack">label</div>\n');
  repo.write('README.md', 'Fixture project.\n');
  repo.write('test/run.js', RUNNER);
  repo.write('test/pack.test.js', PACK_TEST);
  repo.commit('chore: base');
  publishMain(repo);
  repo.git('checkout', '-q', '-b', 'feature/pack');

  const coverage = (filter?: string) => {
    fs.rmSync(path.join(repo.dir, 'coverage'), { recursive: true, force: true });
    const args = ['node', 'test/run.js', ...(filter ? [filter] : [])];
    return spawnSync(path.join(BIN, tool), args, { cwd: repo.dir, encoding: 'utf8' })
      .status as number;
  };
  const cli = (args: string[], options: { stdin?: string; cwd?: string } = {}) =>
    runCli(options.cwd ?? repo.dir, args, options.stdin);
  const test = async () => {
    const status = coverage();
    const stamped = await cli(['stamp', '--exit-code', String(status), '--complete']);
    if (stamped.code !== 0) throw new Error(stamped.err);
    return status;
  };
  return { ...repo, tool, coverage, cli, test };
}

/** The line git writes to a pre-push hook for pushing a local branch to the same name. */
export function pushLine(repo: Repo, branch: string, remoteSha = '0'.repeat(40)): string {
  return `refs/heads/${branch} ${repo.git('rev-parse', branch)} refs/heads/${branch} ${remoteSha}\n`;
}
