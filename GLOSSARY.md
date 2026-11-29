# Glossary

Terms as the README uses them.

**Integration line**: a remote branch that work is merged into: the `target` (or the remote's HEAD branch) and every remote branch matching the `targets` patterns, except the branch being judged.

**Base**: the commit the delta starts from: the first commit on the head's first parent line that an integration line (or, for a push to an existing branch, the remote branch) already holds. Everything reachable from the base is old code and is never charged.

**Head**: the commit being judged, for example the tip of a pushed branch.

**Own commit**: a commit on the first parent line from the head down to the base: the commits made on the branch itself, merge commits included. Commits that arrive through the second parent of a merge belong to another branch and are not own commits.

**Delta**: the set of changed lines of a commit range.

**Changed line**: a line of the head that an own commit added or modified and that no later own commit removed. Not changed: a deleted line, a file that was only renamed, a line moved unchanged from old code, a line a verified revert restored and, by default, a line whose only change is whitespace. A line that a merge commit itself writes (a conflict resolution that matches no parent) is a changed line.

**Move**: a block of lines that own commits deleted from old code and added unchanged somewhere else in the same push. Each deleted line pays for one added line, so a block that now exists twice is a copy, and a copy is changed code.

**Revert**: a commit whose message names the commit it reverts and whose change is the exact inverse of that commit's change. Its lines are not changed lines.

**Executable line**: a changed line that holds code outside comments and that the report records: with Istanbul JSON, a line inside a statement or a function entry; with lcov, a line with a `DA` record.

**Branch**: one possible path at a decision point (an `if`, a ternary, a logical operator, a `switch` case, a default value), as the coverage report records it.

**Covered**: an executable line whose innermost statement or function entry the tests ran at least once; a branch the tests took at least once.

**Report**: the coverage file a test run writes, in Istanbul JSON (`coverage-final.json`) or lcov (`lcov.info`) format.

**Measured file**: a file that appears in the report.

**Expected file**: a file absent from the report that the include globs say should have been measured. Its changed lines count as not covered.

**Not measured**: a changed file that is neither measured nor expected, such as a template or a document. It is ignored and named once.

**Loadable file**: an untracked file a test run could load: its extension is a loadable extension and it lies under the measured globs or the test globs. A loadable file makes the working tree dirty for the stamp.

**Stamp**: a small file a test run leaves next to the report that records which commit the report belongs to, whether the working tree was clean, the report's hash, the test command's exit status and whether the whole suite ran.

**Empty input**: pre-push input without a single ref line, because the hook runner did not pass git's standard input on. By default the check cannot judge it.

**Verdict**: pass, fail (coverage missing) or cannot judge.
