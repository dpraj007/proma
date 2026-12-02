// Read the v1 project files from disk (read-only).
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readTextIfExists } from '../text.mjs';

const at = (root, rel) => readTextIfExists(join(root, ...rel.split('/')));

function listMd(root, rel) {
  try {
    return readdirSync(join(root, ...rel.split('/')), { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.endsWith('.md'))
      .map((e) => e.name)
      .sort();
  } catch {
    return [];
  }
}

/**
 * Everything migrate reads: { state, roadmap, backlog, inbox, todo, progress,
 * adrs: [{ name, file }], adrIndex, archive: [{ name, file }], archiveReadme,
 * claude, agents }. Each `file` is a readText() result; absent files are null.
 */
export function readSources(root) {
  const named = (dir, skip) => listMd(root, dir).filter((n) => n !== skip).map((name) => ({ name, file: at(root, `${dir}/${name}`) }));
  return {
    state: at(root, 'proma/STATE.md'),
    roadmap: at(root, 'proma/ROADMAP.md'),
    backlog: at(root, 'proma/BACKLOG.md'),
    inbox: at(root, 'proma/INBOX.md'),
    todo: at(root, 'proma/TODO.md'),
    progress: at(root, 'proma/PROGRESS.md'),
    adrs: named('proma/decisions', 'INDEX.md'),
    adrIndex: at(root, 'proma/decisions/INDEX.md'),
    archive: named('proma/archive', 'README.md'),
    archiveReadme: at(root, 'proma/archive/README.md'),
    extensions: at(root, 'proma/EXTENSIONS.md'),
    log: at(root, 'proma/LOG.md'),
  };
}
