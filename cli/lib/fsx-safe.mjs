// Symlink-aware path safety for fsx.writeAll (resolveInside alone is lexical).
//  - Inside proma/ no path component may be a symlink or junction: ProMa owns that
//    tree and a link there is how a write would escape the repository.
//  - Elsewhere (AGENTS.md, CLAUDE.md, .gitignore, ...) a link is allowed when its
//    real target stays inside the real project root; a write to a link as the last
//    component is written THROUGH to the target (never replaces the link).
import { lstatSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { PromaError } from './errors.mjs';

const GUARDED_DIR = 'proma';

const within = (realRoot, real) => {
  const rel = relative(realRoot, real);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
};

const lstatOrNull = (path) => {
  try {
    return lstatSync(path);
  } catch (err) {
    if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return null;
    throw err;
  }
};

const realOrNull = (path) => {
  try {
    return realpathSync(path);
  } catch {
    return null;
  }
};

/**
 * Describe `rel` (root-relative POSIX) when it is, or goes through, a link:
 * { link: false } or { link: true, real: string|null, inside: boolean, at: string }
 * where `at` is the first linked component. `real` is null for a dangling link.
 */
export function linkInfo(rootDir, rel) {
  const root = resolve(rootDir);
  const realRoot = realOrNull(root) ?? root;
  let cur = root;
  const parts = rel.split('/');
  for (let i = 0; i < parts.length; i += 1) {
    cur = join(cur, parts[i]);
    const st = lstatOrNull(cur);
    if (st === null) return { link: false };
    if (st.isSymbolicLink()) {
      const real = realOrNull(cur);
      return { link: true, real, inside: real !== null && within(realRoot, real), at: parts.slice(0, i + 1).join('/'), last: i === parts.length - 1 };
    }
  }
  return { link: false };
}

/** True when two root-relative paths exist and resolve to the same file. */
export function sameFile(rootDir, relA, relB) {
  const a = realOrNull(join(resolve(rootDir), ...relA.split('/')));
  const b = realOrNull(join(resolve(rootDir), ...relB.split('/')));
  return a !== null && a === b;
}

const refuse = (rel, message) => new PromaError('E_PATH', `${message}: ${rel}`, { path: rel });

/**
 * Throw E_PATH when any component of `rel` under proma/ is a link (nothing is written).
 * Used for backup directories as well as for ordinary targets.
 */
export function refuseLinksInProma(rootDir, rel) {
  if (rel.split('/')[0] !== GUARDED_DIR) return;
  const info = linkInfo(rootDir, rel);
  if (info.link) throw refuse(info.at, 'refusing to write through a symlink inside proma/');
}

/**
 * Resolve the file `writeAll` must really touch for `rel`.
 * Returns the absolute path to use (the link target for a linked file) or throws E_PATH
 * for a link inside proma/, a dangling link, or a link that leaves the project root.
 * A delete (`isDelete`) of a linked file removes the link itself.
 */
export function safeTarget(rootDir, rel, abs, isDelete, depth = 0) {
  refuseLinksInProma(rootDir, rel);
  const info = linkInfo(rootDir, rel);
  if (!info.link) return abs;
  if (depth > 8) throw refuse(rel, 'too many levels of symlinks');
  if (info.real === null) throw refuse(info.at, 'refusing to write through a dangling symlink');
  if (!info.inside) throw refuse(info.at, 'refusing to write through a symlink that leaves the project root');
  if (info.last && isDelete) return abs;
  if (info.last && statSync(info.real).isDirectory()) throw refuse(rel, 'refusing to replace a symlinked directory with a file');
  const rest = rel.split('/').slice(info.at.split('/').length);
  const real = join(info.real, ...rest);
  const realRoot = realOrNull(resolve(rootDir)) ?? resolve(rootDir);
  const next = relative(realRoot, real).split(sep).join('/');
  return safeTarget(realRoot, next, real, isDelete, depth + 1);
}
