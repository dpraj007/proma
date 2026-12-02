// Backups for fsx.writeAll: every original goes to
// `proma/.backup/<YYYYMMDD-HHMMSS>[-n]/<original relative path>`. A backup is
// never overwritten: each run gets its own directory (a numeric suffix is
// added when the timestamp is taken). Nothing is written next to user files.
import { copyFileSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { PromaError } from './errors.mjs';
import { refuseLinksInProma } from './fsx-safe.mjs';

export const BACKUP_ROOT = 'proma/.backup';
export const GITIGNORE_PATH = '.gitignore';
/** The .gitignore line that keeps backups out of commits. */
export const GITIGNORE_LINE = `${BACKUP_ROOT}/`;
const IGNORED_FORMS = new Set([BACKUP_ROOT, `${BACKUP_ROOT}/`, `/${BACKUP_ROOT}`, `/${BACKUP_ROOT}/`, `${BACKUP_ROOT}/*`, `${BACKUP_ROOT}/**`]);

/** True when a .gitignore line already ignores the backup directory. */
export const ignoresBackups = (text) => text.split('\n').some((l) => IGNORED_FORMS.has(l.trim()));
const pad = (n, width = 2) => String(n).padStart(width, '0');

/** `YYYYMMDD-HHMMSS` in local time. */
export function stamp(date) {
  const d = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
  return `${d}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

/** Create a fresh, empty backup directory; returns its root-relative POSIX path. */
export function createBackupDir(rootAbs, date) {
  refuseLinksInProma(rootAbs, BACKUP_ROOT);
  const base = `${BACKUP_ROOT}/${stamp(date)}`;
  mkdirSync(join(rootAbs, ...BACKUP_ROOT.split('/')), { recursive: true });
  for (let n = 0; n < 1000; n += 1) {
    const rel = n === 0 ? base : `${base}-${n}`;
    try {
      mkdirSync(join(rootAbs, ...rel.split('/')));
      return rel;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
    }
  }
  throw new PromaError('E_WRITE', `cannot find a free backup directory under ${BACKUP_ROOT}`);
}

/** True for an item that is wanted in the backup and exists as a file (identical content is still saved). */
export function needsBackup(item, all) {
  if (!(all || item.backup)) return false;
  try {
    return statSync(item.abs).isFile();
  } catch {
    return false;
  }
}

/**
 * Copy the originals of `items` into one new backup directory.
 * Returns { dir, files } (root-relative POSIX paths); `dir` is null when nothing needed a backup.
 * Throws the raw fs error so the caller can map it to E_WRITE.
 */
export function backupItems(rootAbs, items, all, date) {
  const wanted = items.filter((it) => needsBackup(it, all));
  if (wanted.length === 0) return { dir: null, files: [] };
  const dir = createBackupDir(rootAbs, date);
  const files = wanted.map((it) => {
    const dest = join(rootAbs, ...dir.split('/'), ...it.rel.split('/'));
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(it.abs, dest);
    return `${dir}/${it.rel}`;
  });
  return { dir, files };
}
