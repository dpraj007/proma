// Project root discovery: the one rule every command follows (see "Command conventions" in README.md).
//
// 1. An explicit `--root` wins, resolved against cwd.
// 2. Otherwise the nearest directory at or above cwd that holds proma/STATE.md.
// 3. Otherwise cwd itself (the command then reports "no ProMa project here", or `init` scaffolds one).
import { statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { PATHS } from './spec.mjs';

const isFile = (path) => {
  try { return statSync(path).isFile(); } catch { return false; }
};
const isDir = (path) => {
  try { return statSync(path).isDirectory(); } catch { return false; }
};

/** True when `dir` itself holds proma/STATE.md: the marker of a ProMa project. */
export const isProjectRoot = (dir) => isFile(join(dir, ...PATHS.state.split('/')));

/** True when `dir` has a proma/ directory (a project, possibly a broken one: `check` reports what is missing). */
export const hasProma = (dir) => isDir(join(dir, PATHS.dir));

/** The nearest directory at or above `start` that is a project root, or null. Stops at the filesystem root. */
export function findProjectRoot(start) {
  for (let dir = resolve(start); ; dir = dirname(dir)) {
    if (isProjectRoot(dir)) return dir;
    if (dirname(dir) === dir) return null;
  }
}

/** The nearest project root strictly above `dir` (never `dir` itself), or null: what `init` must not nest inside. */
export function findEnclosingProject(dir) {
  const parent = dirname(resolve(dir));
  return parent === resolve(dir) ? null : findProjectRoot(parent);
}

/**
 * The root a command operates on. `root` is the `--root` option (or undefined/null), `cwd` the working
 * directory (`io.cwd`). Throws a TypeError when `cwd` is missing: that is a bug in the caller.
 */
export function resolveRoot({ root, cwd }) {
  const base = resolve(cwd);
  if (root) return resolve(base, root);
  return findProjectRoot(base) ?? base;
}
