/**
 * False for a line that is blank or holds only a comment in C family syntax
 * (line comments, a block comment on one line, block comment edges and
 * continuation lines that start with an asterisk). Such a line is never charged,
 * even when a report such as V8 coverage lists it.
 */
export function isCodeLine(text: string): boolean {
  let rest = text.trim();
  while (rest.startsWith('/*') && rest.includes('*/', 2))
    rest = rest.slice(rest.indexOf('*/', 2) + 2).trim();
  if (rest === '' || rest.startsWith('//') || rest.startsWith('/*')) return false;
  return !(rest === '*' || rest.startsWith('* ') || rest.startsWith('*/'));
}
