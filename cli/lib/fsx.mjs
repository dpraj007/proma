// Safe file writes for every command that changes a project (plan: "Write safety").
// All contents are computed in memory by the caller; writeAll validates every
// path, writes temp files next to the targets, optionally backs originals up,
// then renames the temp files over the originals.
import {
  writeFileSync, renameSync, copyFileSync, unlinkSync, mkdirSync, existsSync, statSync,
} from 'node:fs';
import { resolve, relative, dirname, basename, isAbsolute, join, sep } from 'node:path';
import { randomBytes } from 'node:crypto';
import { PromaError } from './errors.mjs';

const toPosix = (p) => p.split(sep).join('/');

/**
 * Resolve `path` (relative to `rootDir`, or absolute) and verify it stays
 * inside `rootDir`. Returns the absolute path; throws PromaError E_PATH for
 * traversal, empty paths, NUL bytes, or the root itself.
 * (Symlinks are not resolved.)
 */
export function resolveInside(rootDir, path) {
  const root = resolve(rootDir);
  if (typeof path !== 'string' || path === '' || path.includes('\0')) {
    throw new PromaError('E_PATH', `invalid path: ${JSON.stringify(path)}`, { path });
  }
  const abs = resolve(root, path.replaceAll('\\', sep).replaceAll('/', sep));
  const rel = relative(root, abs);
  if (rel === '' || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    throw new PromaError('E_PATH', `path escapes the project root: ${path}`, { path });
  }
  return abs;
}

function plan(rootDir, files) {
  if (!Array.isArray(files)) throw new PromaError('E_ARGS', 'files must be an array of { path, content }');
  const seen = new Set();
  return files.map((f) => {
    if (!f || (typeof f.content !== 'string' && f.content !== null)) {
      throw new PromaError('E_ARGS', `content of ${f && f.path} must be a string or null`, { path: f && f.path });
    }
    const abs = resolveInside(rootDir, f.path);
    if (seen.has(abs)) throw new PromaError('E_PATH', `duplicate target: ${f.path}`, { path: f.path });
    seen.add(abs);
    return { abs, rel: toPosix(relative(resolve(rootDir), abs)), content: f.content };
  }).map((it) => ({ ...it, rank: commitRank(it) }))
    .sort((a, b) => a.rank - b.rank || (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
}

// Commit order (partial failure must never lose data). New files and archive/
// files go first so a record is stored before it leaves its live file; deletions
// come after every replacement; STATE.md is last, the commit marker (a failed
// run never bumps last_tick, so the operation can simply be re-run).
const STATE_REL = 'proma/STATE.md';
function commitRank(it) {
  if (it.rel === STATE_REL) return 3;
  if (it.content === null) return 2;
  return !existsSync(it.abs) || it.rel.startsWith('proma/archive/') ? 0 : 1;
}

function cleanup(temps) {
  for (const t of temps) {
    try { unlinkSync(t); } catch { /* already gone */ }
  }
}

const fail = (message, details, cause) => {
  const err = new PromaError('E_WRITE', message, details);
  err.cause = cause;
  return err;
};

function stage(items) {
  const temps = [];
  for (const it of items.filter((i) => i.content !== null)) {
    const tmp = join(dirname(it.abs), `.${basename(it.abs)}.${randomBytes(4).toString('hex')}.tmp`);
    try {
      mkdirSync(dirname(it.abs), { recursive: true });
      writeFileSync(tmp, it.content, 'utf8');
      temps.push(tmp);
      it.tmp = tmp;
    } catch (cause) {
      cleanup([...temps, tmp]);
      throw fail(`cannot write ${it.rel}: ${cause.message}`, { changed: [], failed: it.rel, backups: [] }, cause);
    }
  }
  return temps;
}

function backupAll(items, temps) {
  const backups = [];
  for (const it of items) {
    if (!existsSync(it.abs) || !statSync(it.abs).isFile()) continue;
    try {
      copyFileSync(it.abs, `${it.abs}.bak`);
      backups.push(`${it.rel}.bak`);
    } catch (cause) {
      cleanup(temps);
      throw fail(`cannot back up ${it.rel}: ${cause.message}`, { changed: [], failed: it.rel, backups }, cause);
    }
  }
  return backups;
}

/**
 * Write (or delete) a set of files.
 * @param {string} rootDir
 * @param {{path: string, content: string|null}[]} files  content null deletes the file
 * @param {{backup?: boolean}} [options]  backup copies each existing original to `<file>.bak` first
 * @returns {{written: string[], created: string[], backedUp: string[], removed: string[]}} root-relative POSIX paths
 * @throws PromaError E_PATH (unsafe path, nothing written), E_ARGS, or E_WRITE with
 *   details { changed: string[], failed: string, backups: string[] }; temp files are always removed.
 */
export function writeAll(rootDir, files, { backup = false } = {}) {
  const items = plan(rootDir, files);
  const created = items.filter((i) => i.content !== null && !existsSync(i.abs)).map((i) => i.rel).sort();
  const temps = stage(items);
  const backedUp = backup ? backupAll(items, temps) : [];
  const changed = [];
  const removed = [];
  for (const it of items) {
    try {
      if (it.content === null) {
        if (existsSync(it.abs)) { unlinkSync(it.abs); removed.push(it.rel); }
      } else {
        renameSync(it.tmp, it.abs);
        temps.splice(temps.indexOf(it.tmp), 1);
      }
      changed.push(it.rel);
    } catch (cause) {
      cleanup(temps);
      throw fail(`cannot replace ${it.rel}: ${cause.message}. Changed: ${changed.join(', ') || 'none'}. Backups: ${backedUp.join(', ') || 'none'}`,
        { changed: [...changed], failed: it.rel, backups: backedUp }, cause);
    }
  }
  return {
    written: items.filter((i) => i.content !== null).map((i) => i.rel).sort(),
    created,
    backedUp,
    removed: removed.sort(),
  };
}
