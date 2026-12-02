// `--write`: back up proma/, apply the planned change set atomically,
// re-render the views and run `check` (PROTOCOL §16: nothing is committed).
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative, sep } from 'node:path';
import { PromaError } from '../errors.mjs';
import { PATHS } from '../spec.mjs';
import { writeAll } from '../fsx.mjs';
import { loadProject } from '../project.mjs';
import { renderViews } from '../render.mjs';
import { checkProject } from '../check/index.mjs';
import { viewChanges } from './stage.mjs';

const BACKUP_PREFIX = '.v1-backup-';
const MAX_SUFFIX = 99;

/** First free `proma/.v1-backup-<date>[-n]` directory name (root-relative POSIX). */
export function chooseBackupDir(root, today) {
  const base = `proma/${BACKUP_PREFIX}${today}`;
  for (let n = 1; n <= MAX_SUFFIX; n += 1) {
    const rel = n === 1 ? base : `${base}-${n}`;
    if (!existsSync(join(root, ...rel.split('/')))) return rel;
  }
  throw new PromaError('E_MIGRATE', `no free backup directory name under proma/ (${base} to ${base}-${MAX_SUFFIX} all exist); remove an old backup first`);
}

/** Map of relative path -> sha256 for every file under `dir`, skipping the backup directories. */
export function treeDigest(dir) {
  const out = new Map();
  const walk = (abs) => {
    for (const e of readdirSync(abs, { withFileTypes: true })) {
      const full = join(abs, e.name);
      if (abs === dir && e.name.startsWith(BACKUP_PREFIX)) continue;
      if (e.isDirectory()) walk(full);
      else if (e.isFile()) out.set(relative(dir, full).split(sep).join('/'), createHash('sha256').update(readFileSync(full)).digest('hex'));
    }
  };
  walk(dir);
  return out;
}

/**
 * Copy proma/ (minus earlier backups) to `rel`, then verify the copy byte for
 * byte. Throws PromaError E_MIGRATE and leaves the project untouched on failure.
 */
export function backupTree(root, rel) {
  const src = join(root, 'proma');
  const dest = join(root, ...rel.split('/'));
  try {
    mkdirSync(dest, { recursive: false });
    for (const e of readdirSync(src, { withFileTypes: true })) {
      if (e.name.startsWith(BACKUP_PREFIX)) continue;
      cpSync(join(src, e.name), join(dest, e.name), { recursive: true, errorOnExist: true, force: false });
    }
  } catch (err) {
    throw new PromaError('E_MIGRATE', `backup to ${rel} failed (${err.message}); nothing was changed`, { backup: rel });
  }
  const before = treeDigest(src);
  const after = treeDigest(dest);
  const same = before.size === after.size && [...before].every(([k, v]) => after.get(k) === v);
  if (!same) throw new PromaError('E_MIGRATE', `backup ${rel} does not match proma/; nothing was changed`, { backup: rel });
  return { dir: rel, files: before.size };
}

/** Views that differ from a fresh render of the migrated project are rewritten (§13). */
function refreshViews(root) {
  const model = loadProject(root);
  const fresh = renderViews(model);
  const paths = [['todo', PATHS.todo], ['progress', PATHS.progress]].filter(([k]) => model.views[k]?.text !== fresh[k]).map(([, path]) => path);
  if (paths.length === 0) return model;
  writeAll(root, viewChanges(root, model).filter((v) => paths.includes(v.path)));
  return loadProject(root);
}

/**
 * Apply `plan.changes` after a verified backup. Returns { backup, written, removed, check }
 * where `check` is the result of `proma check` on the migrated project.
 */
export function applyMigration(root, plan, today) {
  if (!statSync(join(root, 'proma')).isDirectory()) throw new PromaError('E_MIGRATE', 'proma/ is not a directory');
  const backup = backupTree(root, chooseBackupDir(root, today));
  let result;
  try {
    result = writeAll(root, plan.changes);
  } catch (err) {
    if (!(err instanceof PromaError) || err.code !== 'E_WRITE') throw err;
    throw new PromaError('E_WRITE', `${err.message}. proma/ was backed up to ${backup.dir}; copy the files back from there to restore it`, { ...err.details, backup: backup.dir });
  }
  const check = checkProject(refreshViews(root));
  return { backup, written: result.written, removed: result.removed, check };
}
