export const HELP = `Usage:
  delta-coverage [check] [options]    judge the coverage of the changed lines
  delta-coverage stamp [options]      vouch for a fresh report after a test run

Check options (each also works as a key in .deltarc.json):
  --mode <branch|pre-push|ci>         which commits to judge (default branch)
  --base <rev> --head <rev>           the range, in ci mode
  --remote <name>                     remote of the pushed or compared branch (default origin)
  --target <branch>                   integration branch on the remote (default its HEAD branch)
  --targets <pattern>                 further integration lines on the remote, such as 'release/*'
  --coverage-dir <dir>                where to look for a report (default coverage)
  --report <file>                     the report to read, instead of looking
  --format <auto|istanbul|lcov>       report format (default auto)
  --source-root <dir>                 base of relative report paths and of the nyc or c8 config
  --threshold <0-100>                 share of changed lines and branches to cover (default 100)
  --no-branches                       judge lines only
  --include <glob> --exclude <glob>   files that should be measured (default from nyc or c8)
  --on-missing-coverage <fail|warn|skip>
                                      a file that should be measured but is not in the report
  --stamp <required|optional|ignore>  stamp policy (default required, optional in ci mode)
  --no-stamp                          same as --stamp ignore
  --no-ignore-whitespace              charge whitespace only edits
  --test-command <command>            named in the remedy when the report cannot be trusted
  --on-empty-input <cannot-judge|pass>
                                      pre-push input without a ref line (default cannot-judge)
  --config <file>                     config file to read instead of searching
  --json                              print the result as JSON
  --debug                             print stack traces

Stamp options:
  --exit-code <n>                     exit status of the test command (required)
  --complete                          the whole suite ran, without filters
  --coverage-dir, --report, --format, --config, --json as above

Exit codes:
  0  pass
  1  changed lines or branches not covered
  2  cannot judge (stamp, report or git range)
  3  usage or config error`;
