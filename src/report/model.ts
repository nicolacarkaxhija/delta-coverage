/** One outcome of a branch point: arm `index` of block `block`. */
export interface BranchArm {
  block: string;
  index: number;
  hits: number;
}

/** Coverage of one source file: hit counts per executable line and branch arms per line. */
export interface FileCoverage {
  lines: Map<number, number>;
  branches: Map<number, BranchArm[]>;
}

/** A file as a report names it, before its path is mapped into the repository. */
export interface ReportedFile extends FileCoverage {
  path: string;
}

/** Coverage keyed by repository relative path with forward slashes. */
export type CoverageModel = Map<string, FileCoverage>;

export function emptyFile(path: string): ReportedFile {
  return { path, lines: new Map(), branches: new Map() };
}

export function addLineHits(file: FileCoverage, line: number, hits: number): void {
  file.lines.set(line, (file.lines.get(line) ?? 0) + hits);
}

export function addBranchHits(
  file: FileCoverage,
  line: number,
  block: string,
  index: number,
  hits: number,
): void {
  const arms = file.branches.get(line) ?? [];
  const arm = arms.find((a) => a.block === block && a.index === index);
  if (arm) arm.hits += hits;
  else arms.push({ block, index, hits });
  file.branches.set(line, arms);
}

/** Folds a second record of the same file into the first. */
export function mergeInto(target: FileCoverage, source: FileCoverage): void {
  source.lines.forEach((hits, line) => addLineHits(target, line, hits));
  source.branches.forEach((arms, line) =>
    arms.forEach((arm) => addBranchHits(target, line, arm.block, arm.index, arm.hits)),
  );
}
