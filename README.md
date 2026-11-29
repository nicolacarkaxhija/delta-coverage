# delta-coverage

Gate a push or a pull request on the coverage of the lines it changes, not on the coverage of the whole codebase.

The rule: every changed executable line is covered by a test, and every branch on a changed line is taken. Old code is not charged, so a one line fix in an untested legacy file passes as long as that line is tested. Terms such as _changed line_, _own commit_ and _stamp_ are defined in [GLOSSARY.md](GLOSSARY.md).

## What counts as changed

- Only lines the pusher's own commits added or modified: the commits on the branch's first parent line that no integration line already holds. After a rebase onto a moved target and a force push, only the rebased own commits count.
- Deleted lines, pure renames and, by default, whitespace only edits charge nothing.
- Moves are free, copies are charged. A block that own commits deleted from old code and that appears unchanged elsewhere, in the same file or another file of the same push, charges nothing. A block that now exists twice is new code. Code an own commit added and a later own commit moved is still new.
- Lines that arrive by merging another branch are not charged. A merge commit is charged only for what it writes itself, such as a conflict resolution.
- A revert is free when its message names the reverted commit (git's `This reverts commit <sha>` line) and its change is the exact inverse of that commit's change. A commit that only claims to revert is charged like any other.
- A cherry-picked commit is charged to the pusher.
- Only executable lines count: see [Executable lines and branches](#executable-lines-and-branches).

## Install

```sh
npm install --save-dev delta-coverage
```

The package needs Node and git. It reads the report your test runner already writes; it does not run your tests. Call the installed binary (`./node_modules/.bin/delta-coverage` or `npx --no-install delta-coverage`), never a bare `npx delta-coverage`, which may fetch another version from the registry.

## Quick start

```sh
npx nyc --reporter=json --reporter=lcov npm test   # or c8, Jest, Vitest: any Istanbul JSON or lcov report
npx --no-install delta-coverage stamp --exit-code $? --complete
npx --no-install delta-coverage
```

Without arguments the check judges the checked out branch against the integration line it forked from.

## Modes

| Mode                                      | Judges                                                    | Own commits                                                                                                                                                             | Stamp by default |
| ----------------------------------------- | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| `branch` (default of the CLI and the API) | the checked out branch                                    | first parent commits of `HEAD` that no integration line holds                                                                                                           | required         |
| `pre-push`                                | each ref git hands the hook on standard input, on its own | for a new remote branch, as in `branch`; for an existing one, also leaving out what the remote branch already holds, so a fast forward push judges only its new commits | required         |
| `ci`                                      | `--head`                                                  | first parent commits of `--head` that `--base` does not hold                                                                                                            | optional         |

### Integration lines

`target` is the main integration branch on the remote. When it is not set, the remote's HEAD branch is used (`git remote set-head origin --auto` sets it in a clone that lacks it). Nothing assumes a branch name.

`targets` adds further lines as branch name patterns, such as `release/*` and `hotfix/*`. Every remote branch that matches, except the branch being judged, is an integration line. A pushed branch is measured against the line it forked from most recently: commits that any integration line already holds are never own commits. A hotfix branch cut from the main line is therefore measured against the main line, and a branch cut from a release line against that release line.

### Pre-push input

In `pre-push` mode, deleted branches and tags are skipped with a line, and the checked out branch plays no part unless it is the one pushed.

Input without a single ref line means the hook runner did not pass git's standard input to the check. With `onEmptyInput: cannot-judge`, the default and the recommended value, the check refuses with exit 2 and says so. `pass` lets such a push through. A terminal on standard input, or a pipe that stays silent, counts as empty input after a short wait, so the hook never hangs.

## The stamp

A report can be stale (made before the last commit), partial (a filtered run), made from a dirty tree, or written by a run that failed. Judging such a report gives a verdict nobody should trust, so the check needs proof that the report belongs to the commit it judges.

After the test run, write the stamp:

```sh
npm run test:coverage; status=$?
npx --no-install delta-coverage stamp --exit-code "$status" --complete
```

`stamp` records the commit, whether the working tree was clean, the hash of each report file, the exit status you pass and the `--complete` flag, which you pass only when the whole suite ran. It writes `delta-stamp.json` next to the report. The exit status and `--complete` are your word: the stamp proves the report and the commit, not how the tests ran.

A tracked file with uncommitted changes makes the tree dirty. An untracked file makes it dirty only when a test run could load it: its extension is in `loadableExtensions` and it lies under the measured globs or the `tests` globs. Other untracked files, such as notes or scratch documents, do not block. The refusal names the untracked files that did.

The check refuses (exit 2) with one line saying what to run when the stamp is missing, a report changed after stamping, the stamped commit is not the commit being judged, the tree was dirty, the run failed, or the run was not marked complete.

Policies, set with `stamp` or `--stamp`: `required` (the default in `branch` and `pre-push` mode), `optional` (verify a stamp when one exists; the default in `ci` mode, where the pipeline usually makes the report in the same job) and `ignore` (`--no-stamp`).

## Git hook

`.git/hooks/pre-push`, or the equivalent in your hook manager:

```sh
#!/bin/sh
npm run test:coverage; status=$?
./node_modules/.bin/delta-coverage stamp --exit-code "$status" --complete || exit 2
exec ./node_modules/.bin/delta-coverage check --mode pre-push
```

The hook must pass git's standard input through to the check and close it; without it the check refuses. If your hook runner starts scripts in parallel or drops standard input, read the input once in the runner and hand it to the check, or run the tests, the stamp and the check as one script. Do not pass the hook's remote argument: integration lines always come from the configured `remote`, whatever the push target.

## CI

```yaml
- run: npm run test:coverage
- run: npx --no-install delta-coverage check --mode ci --base "origin/${{ github.base_ref }}" --head HEAD
```

Fetch enough history for the merge base (for example `fetch-depth: 0` with `actions/checkout`).

## Configuration

Settings come from built in defaults, then the config file, then the flags you pass: a flag wins over the file, the file wins over the defaults.

The config file is the first of `.deltarc.json`, `.deltarc`, `delta-coverage.config.js`, `delta-coverage.config.cjs` or the `delta-coverage` key of `package.json`, searched from the working directory up to the repository root. `--config <file>` names one explicitly. Unknown keys and wrong types are refused with exit 3.

| Key                  | Flag                     | Default                                      | Meaning                                                            |
| -------------------- | ------------------------ | -------------------------------------------- | ------------------------------------------------------------------ |
| `mode`               | `--mode`                 | `branch`                                     | `branch`, `pre-push` or `ci`                                       |
| `base`, `head`       | `--base`, `--head`       |                                              | the range in `ci` mode                                             |
| `remote`             | `--remote`               | `origin`                                     | remote of the integration lines                                    |
| `target`             | `--target`               | remote HEAD branch                           | main integration branch on the remote                              |
| `targets`            | `--targets`              |                                              | further integration lines, as branch name patterns                 |
| `onEmptyInput`       | `--on-empty-input`       | `cannot-judge`                               | pre-push input without a ref line: `cannot-judge` or `pass`        |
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
| `tests`              |                          | common test directories and spec names       | where tests live, for the untracked file rule of the stamp         |
| `loadableExtensions` |                          | JavaScript, TypeScript and JSON extensions   | extensions of untracked files a test run could load                |

The threshold compares counts (`covered * 100 >= threshold * total`) for the whole range, never rounded percentages.

## Reports

Two formats are read, behind one model of lines with hit counts and branches per line:

- Istanbul JSON, `coverage-final.json` (nyc, c8, Jest, Vitest with the `json` reporter).
- lcov, `lcov.info` (`SF`, `DA`, `BRDA`, `FN` and `FNDA` records; the totals are not needed). Relative and absolute `SF` paths, Windows separators and CRLF line endings are handled.

Without `report`, the check looks in `coverageDir` for `coverage-final.json`, then `lcov.info`. When the chosen report is lcov and a `coverage-final.json` sits next to it, the check reads the JSON instead and says so in one line, because the JSON keeps statement ranges and branch locations. Relative paths in a report are read from `sourceRoot`.

Report paths that map outside the repository, such as a report copied from another working tree or written inside a container, are ignored and counted in one line with an example. When no report path maps into the repository, the check cannot judge (exit 2).

## Executable lines and branches

A changed line holding only comments or whitespace never counts. Comments are read across the whole file at the judged commit, so a block comment without leading asterisks is a comment and a code line that starts with `*` is code; strings, templates and regular expressions never open a comment.

With Istanbul JSON, a line counts as covered when the innermost statement or function entry that holds it ran. A line inside a multi line statement is judged by that statement, and a one line callback that never ran makes its line not covered. A line whose innermost range carries an ignore mark is not executable. Each branch arm is judged on the lines of its own location, so a changed `:` line of a ternary or a new `case` is judged by its own arm; the arms of an `if` sit on its first line.

With lcov, a line counts only when it has a `DA` record, and a function whose `FNDA` count is zero makes its start line not covered. lcov records a line per statement start without columns, and every branch arm on the first line of its construct. Changed code lines without a `DA` record are therefore counted in one line (`N changed lines not judged`), with the advice to add the json reporter. Ignore marks are reflected by the records being absent.

## Which files count

A file in the report is measured. A changed file absent from the report is either _expected_, when it matches the include globs, and then all its changed code lines count as not covered, or _not measured_, and then it is ignored and named in one summary line, which lists the first few files and counts the rest; `--json` lists them all.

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
Reproduce: npx --no-install delta-coverage check --mode ci --base <sha> --head <sha>
```

A branch is named by its position in its branch point. The reproduce line carries every setting you passed, the config file included, so running it from the same directory gives the same verdict.

`--json` prints the same result for tools.

| Code | Meaning                                                                     |
| ---- | --------------------------------------------------------------------------- |
| 0    | pass                                                                        |
| 1    | changed lines or branches not covered                                       |
| 2    | cannot judge: input, stamp, report or git range (also any unexpected error) |
| 3    | usage or config error                                                       |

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

- V8 coverage (c8) does not record a function that never ran when V8 never compiled it, so a changed one line callback that never runs passes under c8; use nyc, or the JSON of a tool that instruments the source, where that matters. V8 also records no branch for a default parameter.
- Neither tool records a branch for optional chaining.
- Two statements that share a line without one holding the other are judged by the shorter one.
- Comment reading decides between a regular expression and a division by the token before the slash; unusual code can mislead it.
- The measured set can differ from what nyc measures in unusual setups (several config sources merged, extensions nyc adds on its own, ESM configs).
- A move is recognised per block of matching lines, with enough letters and digits to rule out trivial lines such as a lone brace.

## License

MIT
