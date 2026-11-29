# delta-coverage

Gate a push or a pull request on the coverage of the lines it changes, not on the coverage of the whole codebase.

The rule: every changed executable line is covered by a test, and every branch on a changed line is taken. Old code is not charged, so a one line fix in an untested legacy file passes as long as that line is tested. Terms such as _changed line_, _own commit_ and _stamp_ are defined in [GLOSSARY.md](GLOSSARY.md).

## What counts as changed

- Only lines the branch's own commits added or modified. Deleted lines, moved lines, pure renames and, by default, whitespace only edits charge nothing.
- Lines that arrive by merging another branch are not charged. A merge commit is charged only for what it writes itself, such as a conflict resolution.
- Only executable lines count: blank lines, comment only lines and lines without a statement in the report are skipped.
- Branches are judged on changed lines only.

## Install

```sh
npm install --save-dev delta-coverage
```

The package needs Node and git. It reads the report your test runner already writes; it does not run your tests.

## Quick start

```sh
npx nyc --reporter=json --reporter=lcov npm test   # or c8, Jest, Vitest: any Istanbul JSON or lcov report
npx delta-coverage stamp --exit-code $? --complete
npx delta-coverage
```

Without arguments the check judges the checked out branch against its merge base with the remote's default branch.

## Modes

| Mode                                      | Judges                                                    | Base                                                                                                                                           | Stamp by default |
| ----------------------------------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| `branch` (default of the CLI and the API) | the checked out branch                                    | merge base of `HEAD` and `<remote>/<target>`                                                                                                   | required         |
| `pre-push`                                | each ref git hands the hook on standard input, on its own | for a new remote branch, the merge base with `<remote>/<target>`; for an existing one, the remote commit, so only the new commits of this push | required         |
| `ci`                                      | `--head`                                                  | merge base of `--base` and `--head`                                                                                                            | optional         |

`target` is the integration branch on the remote. When it is not set, the remote's HEAD branch is used (`git remote set-head origin --auto` sets it in a clone that lacks it). Nothing assumes a branch name.

In `pre-push` mode, deleted branches and tags are skipped with a line, and the checked out branch plays no part unless it is the one pushed.

## The stamp

A report can be stale (made before the last commit), partial (a filtered run), made from a dirty tree, or written by a run that failed. Judging such a report gives a verdict nobody should trust, so the check needs proof that the report belongs to the commit it judges.

After the test run, write the stamp:

```sh
npm run test:coverage; status=$?
npx delta-coverage stamp --exit-code "$status" --complete
```

`stamp` records the commit, whether the working tree was clean (and a hash of the uncommitted changes when not), the hash of each report file, the exit status you pass and the `--complete` flag, which you pass only when the whole suite ran. It writes `delta-stamp.json` next to the report.

The check refuses (exit 2) with one line saying what to run when the stamp is missing, a report changed after stamping, the stamped commit is not the commit being judged, the tree was dirty, the run failed, or the run was not marked complete.

Policies, set with `stamp` or `--stamp`: `required` (the default in `branch` and `pre-push` mode), `optional` (verify a stamp when one exists; the default in `ci` mode, where the pipeline usually makes the report in the same job) and `ignore` (`--no-stamp`).

## Git hook

`.git/hooks/pre-push`, or the equivalent in your hook manager:

```sh
#!/bin/sh
npm run test:coverage; status=$?
npx delta-coverage stamp --exit-code "$status" --complete || exit 2
exec npx delta-coverage check --mode pre-push --remote "$1"
```

The hook must pass git's standard input through to the check. If your hook runner starts scripts in parallel or drops standard input, run the tests, the stamp and the check as one script.

## CI

```yaml
- run: npm run test:coverage
- run: npx delta-coverage check --mode ci --base "origin/${{ github.base_ref }}" --head HEAD
```

Fetch enough history for the merge base (for example `fetch-depth: 0` with `actions/checkout`).

## Configuration

Settings come from built in defaults, then the config file, then the flags you pass: a flag wins over the file, the file wins over the defaults.

The config file is the first of `.deltarc.json`, `.deltarc`, `delta-coverage.config.js`, `delta-coverage.config.cjs` or the `delta-coverage` key of `package.json`, searched from the working directory up to the repository root. `--config <file>` names one explicitly. Unknown keys and wrong types are refused with exit 3.

| Key                  | Flag                     | Default                                      | Meaning                                                            |
| -------------------- | ------------------------ | -------------------------------------------- | ------------------------------------------------------------------ |
| `mode`               | `--mode`                 | `branch`                                     | `branch`, `pre-push` or `ci`                                       |
| `base`, `head`       | `--base`, `--head`       |                                              | the range in `ci` mode                                             |
| `remote`             | `--remote`               | `origin`                                     | remote of the compared branch                                      |
| `target`             | `--target`               | remote HEAD branch                           | integration branch on the remote                                   |
| `coverageDir`        | `--coverage-dir`         | `coverage`                                   | where to look for a report                                         |
| `report`             | `--report`               |                                              | the report file, instead of looking                                |
| `format`             | `--format`               | `auto`                                       | `auto`, `istanbul` or `lcov`                                       |
| `sourceRoot`         | `--source-root`          | the directory holding the coverage directory | base of relative report paths and of the nyc or c8 config          |
| `threshold`          | `--threshold`            | `100`                                        | share of changed lines, and of branches, that must be covered      |
| `branches`           | `--no-branches`          | `true`                                       | judge branches on changed lines                                    |
| `include`, `exclude` | `--include`, `--exclude` | from nyc or c8                               | files that should be measured                                      |
| `onMissingCoverage`  | `--on-missing-coverage`  | `fail`                                       | an expected file missing from the report: `fail`, `warn` or `skip` |
| `stamp`              | `--stamp`, `--no-stamp`  | per mode                                     | `required`, `optional` or `ignore`                                 |
| `ignoreWhitespace`   | `--no-ignore-whitespace` | `true`                                       | whitespace only edits are not changes                              |
| `testCommand`        | `--test-command`         |                                              | named in the remedy line                                           |

The threshold compares counts (`covered * 100 >= threshold * total`) for the whole range, never rounded percentages.

## Reports

Two formats are read, behind one model of lines with hit counts and branches per line:

- Istanbul JSON, `coverage-final.json` (nyc, c8, Jest, Vitest with the `json` reporter).
- lcov, `lcov.info` (`SF`, `DA`, `BRDA` records; `FN` and the totals are accepted and not needed). Relative and absolute `SF` paths, Windows separators and CRLF line endings are handled.

Without `report`, the check looks in `coverageDir` for `coverage-final.json`, then `lcov.info`, and reads the first one present. Relative paths in a report are read from `sourceRoot`.

What lcov cannot express compared with the JSON: it records a line per statement start only, without columns, so several statements on one line collapse into one line count; it numbers branch arms without their source locations; and it carries no ignore marks, so code excluded with `istanbul ignore` or `c8 ignore` is simply absent. Both formats reflect ignore comments the way the coverage tool applied them, and the check honours that.

## Which files count

A file in the report is measured. A changed file absent from the report is either _expected_, when it matches the include globs, and then all its changed code lines count as not covered, or _not measured_, and then it is ignored and named in one summary line.

The include globs come from `include` and `exclude` in the delta coverage config when `include` is set. Otherwise they come from the coverage tool's config in `sourceRoot`: `.nycrc`, `.nycrc.json`, `nyc.config.js`, `nyc.config.cjs`, `.c8rc`, `.c8rc.json`, or the `nyc` or `c8` key of `package.json`, with the same defaults those tools apply. The JSON output names the source in `measuredSet`. YAML configs are not read; set the globs in the delta coverage config instead. Without any of these, only files in the report count.

With `onMissingCoverage: warn` an expected file missing from the report is named in a warning line and does not fail the check.

## Output and exit codes

For each file with something missing, the uncovered changed lines and untaken branches as `file:line`, then one summary line, then the command that reproduces the verdict:

```text
feature/labels (3f2a9c1d0b7e, base 9b1e4f2a6c3d)
  lib/pack.js:15 not covered
  lib/pack.js:12 branch 2 of 2 not taken
Not measured: README.md, views/page.html
FAIL: 4 of 5 changed lines covered, 1 of 2 branches taken
Reproduce: delta-coverage check --mode ci --base <sha> --head <sha>
```

`--json` prints the same result for tools.

| Code | Meaning                                                              |
| ---- | -------------------------------------------------------------------- |
| 0    | pass                                                                 |
| 1    | changed lines or branches not covered                                |
| 2    | cannot judge: stamp, report or git range (also any unexpected error) |
| 3    | usage or config error                                                |

Errors are one line on standard error; `--debug` adds the stack trace.

## Programmatic API

```js
const { runDeltaCheck, writeStamp } = require('delta-coverage');

await writeStamp({ exitCode: 0, complete: true });
const result = await runDeltaCheck({ mode: 'ci', base: 'origin/main', head: 'HEAD' });
// result.status: 'pass' | 'fail' | 'cannot-judge' | 'usage-error'; result.exitCode as above
```

The options are the config keys above plus `cwd`, `config` and, in `pre-push` mode, `prePushInput` (the hook's standard input as a string). Options you pass win over the config file. Neither function throws; failures come back as a status with a `message`.

## Limits

- Comment detection follows C family syntax (`//`, `/* */` and lines starting with `*`), so a continuation line of a multi line expression that starts with `*` is treated as a comment.
- A changed line inside a statement that starts on an unchanged line is not executable for an Istanbul report, which records statements by their first line.

## License

MIT
