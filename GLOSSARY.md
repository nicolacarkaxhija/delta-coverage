# Glossary

Terms as the README uses them.

**Base**: the commit the delta starts from. Everything already reachable from the base is old code and is never charged.

**Head**: the commit being judged, for example the tip of a pushed branch.

**Own commit**: a commit on the first parent line from the head back to the base: the commits made on the branch itself, merge commits included. Commits that arrive through the second parent of a merge belong to another branch and are not own commits.

**Delta**: the set of changed lines of a commit range.

**Changed line**: a line of the head that an own commit added or modified. A deleted line, a line that only moved, a file that was only renamed and, by default, a line whose only change is whitespace are not changed lines. A line that a merge commit itself writes (a conflict resolution that matches neither parent) is a changed line.

**Executable line**: a changed line that the coverage report counts as code. A blank line, a line holding only a comment, and a line on which the report records no statement are not executable.

**Branch**: one possible path at a decision point (an `if`, a ternary, a logical operator, a `switch` case), as the coverage report records it on a line.

**Covered**: an executable line the tests ran at least once; a branch the tests took at least once.

**Report**: the coverage file a test run writes, in Istanbul JSON (`coverage-final.json`) or lcov (`lcov.info`) format.

**Measured file**: a file that appears in the report.

**Expected file**: a file absent from the report that the include globs say should have been measured. Its changed lines count as not covered.

**Not measured**: a changed file that is neither measured nor expected, such as a template or a document. It is ignored and named once.

**Stamp**: a small file a test run leaves next to the report that records which commit the report belongs to, whether the working tree was clean, the report's hash, the test command's exit status and whether the whole suite ran.

**Verdict**: pass, fail (coverage missing) or cannot judge.
