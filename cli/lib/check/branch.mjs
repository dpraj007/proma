// Is the working tree on the default branch? Only provisional-id depends on it (§7, §17).
import { currentBranch, defaultBranch } from '../git.mjs';

const FALLBACK_DEFAULTS = ['main', 'master'];

/**
 * @param {string} root project root
 * @param {{ branch?: string|null, env?: object }} opts `branch` overrides git (flag or PROMA_BRANCH)
 * @returns {boolean} true when on the default branch, or when the branch is unknown
 *   (no git, detached HEAD): an unknown branch is treated as the default, the safe side.
 */
export function onDefaultBranch(root, { branch = null, env = {} } = {}) {
  const forced = branch ?? env.PROMA_BRANCH ?? null;
  const current = forced ?? currentBranch(root);
  if (current === null) return true;
  const def = defaultBranch(root);
  if (def !== null) return current === def;
  // No origin/HEAD, main or master to compare with: an explicit override is judged
  // against the usual names; a real branch of a repo without any of them is not default.
  return forced !== null ? FALLBACK_DEFAULTS.includes(forced) : false;
}
