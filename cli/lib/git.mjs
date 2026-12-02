// Thin, non-throwing git wrappers (execFileSync, no shell). Every function
// returns null/false/[] semantics when git or a repository is absent.
import { execFileSync } from 'node:child_process';

const TIMEOUT_MS = 5000;

/** Run git in `dir`; returns stdout (untrimmed) or null on any failure. */
function git(dir, args) {
  try {
    return execFileSync('git', args, {
      cwd: dir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: TIMEOUT_MS,
      windowsHide: true,
    });
  } catch {
    return null;
  }
}

/** True if a `git` executable can be run. */
export function gitAvailable() {
  return git(process.cwd(), ['--version']) !== null;
}

/** True if `dir` is inside a git work tree. */
export function isRepo(dir) {
  const out = git(dir, ['rev-parse', '--is-inside-work-tree']);
  return out !== null && out.trim() === 'true';
}

/** Current branch name, or null (not a repo, detached HEAD, no git). */
export function currentBranch(dir) {
  const out = git(dir, ['symbolic-ref', '--short', '-q', 'HEAD']);
  const name = out === null ? '' : out.trim();
  return name === '' ? null : name;
}

const hasRef = (dir, ref) => git(dir, ['rev-parse', '--verify', '--quiet', ref]) !== null;

/**
 * Default branch (§16): `origin/HEAD` when set, else `main`, else `master`
 * (whichever exists locally); null when none can be determined.
 */
export function defaultBranch(dir) {
  const origin = git(dir, ['symbolic-ref', '--short', '-q', 'refs/remotes/origin/HEAD']);
  const name = origin === null ? '' : origin.trim().replace(/^origin\//, '');
  if (name !== '') return name;
  if (!isRepo(dir)) return null;
  for (const candidate of ['main', 'master']) {
    if (hasRef(dir, `refs/heads/${candidate}`)) return candidate;
  }
  return null;
}

/**
 * `git status --porcelain [-- pathspec]` as an array of lines ([] when clean),
 * or null when `dir` is not a repository or git is unavailable.
 */
export function porcelain(dir, pathspec) {
  if (!isRepo(dir)) return null;
  const args = ['status', '--porcelain'];
  if (pathspec) args.push('--', pathspec);
  const out = git(dir, args);
  return out === null ? null : out.split('\n').filter((l) => l !== '');
}
