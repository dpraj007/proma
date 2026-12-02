// Safe file writes for every command that changes a project (plan: "Write safety").
// All contents are computed in memory by the caller; writeAll validates every
// path, writes temp files next to the targets, backs the originals up into
// proma/.backup/<stamp>/ (fsx-backup.mjs), then renames the temp files over them.
import {
  writeFileSync, renameSync, unlinkSync, mkdirSync, existsSync, readFileSync,
} from 'node:fs';
import { resolve, relative, dirname, basename, isAbsolute, join, sep } from 'node:path';
import { randomBytes } from 'node:crypto';
import { PromaError } from './errors.mjs';
import { BACKUP_ROOT, backupItems } from './fsx-backup.mjs';
import { safeTarget } from './fsx-safe.mjs';
import { decodeText } from './text.mjs';

const toPosix = (p) => p.split(sep).join('/');

/**
 * Resolve `path` (relative to `rootDir`, or absolute) and verify it stays
 * inside `rootDir`. Returns the absolute path; throws PromaError E_PATH for
 * traversal, empty paths, NUL bytes, or the root itself. The check is lexical;
 * writeAll adds the symlink checks of fsx-safe.mjs on top.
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
    const lexical = resolveInside(rootDir, f.path);
    const rel = toPosix(relative(resolve(rootDir), lexical));
    const abs = safeTarget(rootDir, rel, lexical, f.content === null);
    if (seen.has(abs)) throw new PromaError('E_PATH', `duplicate target: ${f.path}`, { path: f.path });
    seen.add(abs);
    return { abs, rel, content: f.content, backup: f.backup === true };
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

/**
 * Write (or delete) a set of files.
 * @param {string} rootDir
 * @param {{path: string, content: string|null, backup?: boolean}[]} files  content null deletes the file;
 *   `backup: true` copies the existing original into the backup directory first
 * @param {{backup?: boolean, now?: Date, forceEol?: boolean}} [options]  `backup` backs up every existing target;
 *   `forceEol` allows rewriting a file whose line endings are mixed (otherwise E_MIXED_EOL, nothing written)
 * @returns {{written: string[], created: string[], backedUp: string[], removed: string[], backupDir: string|null}}
 *   root-relative POSIX paths; `backedUp` lists the copies inside `backupDir` (proma/.backup/<stamp>/)
 * @throws PromaError E_PATH (unsafe path, nothing written), E_ARGS, or E_WRITE with
 *   details { changed: string[], failed: string, backups: string[] }; temp files are always removed.
 */
export function writeAll(rootDir, files, { backup = false, now = new Date(), forceEol = false } = {}) {
  const items = plan(rootDir, files);
  if (!forceEol) refuseMixedEol(items);
  const created = items.filter((i) => i.content !== null && !existsSync(i.abs)).map((i) => i.rel).sort();
  const temps = stage(items);
  const saved = backupOriginals(rootDir, items, backup, now, temps);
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
      throw fail(`cannot replace ${it.rel}: ${cause.message}. Changed: ${changed.join(', ') || 'none'}. Backups: ${saved.dir ?? 'none'}`,
        { changed: [...changed], failed: it.rel, backups: saved.files, backupDir: saved.dir }, cause);
    }
  }
  return {
    written: items.filter((i) => i.content !== null).map((i) => i.rel).sort(),
    created,
    backedUp: saved.files,
    removed: removed.sort(),
    backupDir: saved.dir,
  };
}

/** Existing files that would be rewritten although their line endings are mixed (the minority style is lost). */
function refuseMixedEol(items) {
  const mixed = items.filter((it) => {
    if (it.content === null) return false;
    try {
      return decodeText(readFileSync(it.abs)).mixed;
    } catch {
      return false;
    }
  }).map((it) => it.rel);
  if (mixed.length === 0) return;
  throw new PromaError('E_MIXED_EOL', `${mixed.join(', ')} ${mixed.length === 1 ? 'has' : 'have'} mixed line endings (CRLF and LF), and rewriting would normalize every line to the dominant style. Nothing was changed. Fix the line endings by hand, or re-run with --force-eol to allow the normalization.`, { paths: mixed });
}

function backupOriginals(rootDir, items, all, now, temps) {
  try {
    return backupItems(resolve(rootDir), items, all, now);
  } catch (cause) {
    cleanup(temps);
    throw fail(`cannot back up the originals: ${cause.message}`, { changed: [], failed: BACKUP_ROOT, backups: [] }, cause);
  }
}
