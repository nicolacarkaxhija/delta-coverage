import * as path from 'path';

export interface PathContext {
  /** Absolute repository roots that may prefix report paths (for example the real and the logical one). */
  roots: string[];
  /** Repository relative directory that relative report paths start from. */
  sourceRoot: string;
}

function slashes(p: string): string {
  return p.replace(/\\/g, '/');
}

/** Spellings of an absolute directory: as given, Windows drive form and Git Bash form. */
function spellings(dir: string): string[] {
  const d = slashes(dir).replace(/\/+$/, '');
  return [
    d,
    d.replace(/^\/([a-zA-Z])\//, (_, drive: string) => `${drive}:/`),
    d.replace(/^([a-zA-Z]):\//, (_, drive: string) => `/${drive.toLowerCase()}/`),
  ];
}

function isAbsolute(p: string): boolean {
  return p.startsWith('/') || /^[a-zA-Z]:\//.test(p);
}

// Case insensitive, so drive letters and case insensitive file systems match.
function stripPrefix(file: string, prefix: string): string | null {
  if (file.toLowerCase().startsWith(`${prefix.toLowerCase()}/`))
    return file.slice(prefix.length + 1);
  return null;
}

/**
 * Maps a path as a coverage report writes it to a repository relative path
 * with forward slashes, or null when it lies outside the repository.
 */
export function toRepoPath(reported: string, context: PathContext): string | null {
  const file = slashes(reported);
  if (isAbsolute(file)) {
    for (const root of context.roots) {
      for (const prefix of spellings(root)) {
        const rel = stripPrefix(file, prefix);
        if (rel !== null) return rel;
      }
    }
    return null;
  }
  const joined = path.posix.normalize(path.posix.join(context.sourceRoot, file));
  return joined.startsWith('../') || joined === '..' ? null : joined;
}
