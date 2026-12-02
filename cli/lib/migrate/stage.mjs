// Stage a planned change set in a temporary copy of the project so the
// derived views can be rendered and `check` run without touching the real tree.
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readdirSync, copyFileSync, existsSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { loadProject } from '../project.mjs';
import { renderViews } from '../render.mjs';
import { checkProject } from '../check/index.mjs';
import { PATHS } from '../spec.mjs';
import { serializeText, readTextIfExists } from '../text.mjs';

const abs = (dir, rel) => join(dir, ...rel.split('/'));

/** Copy every `.md` under proma/ (skipping dot-directories such as backups) and the root instruction files. */
function copyTree(root, dest, rel) {
  let entries = [];
  try {
    entries = readdirSync(abs(root, rel), { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const child = `${rel}/${e.name}`;
    if (e.isDirectory() && !e.name.startsWith('.')) copyTree(root, dest, child);
    else if (e.isFile() && e.name.endsWith('.md')) {
      mkdirSync(dirname(abs(dest, child)), { recursive: true });
      copyFileSync(abs(root, child), abs(dest, child));
    }
  }
}

function stageDir(root, changes) {
  const dir = mkdtempSync(join(tmpdir(), 'proma-stage-'));
  copyTree(root, dir, 'proma');
  for (const rel of [PATHS.agents, PATHS.claude, PATHS.gitattributes]) {
    if (existsSync(abs(root, rel))) copyFileSync(abs(root, rel), abs(dir, rel));
  }
  for (const c of changes) {
    const target = abs(dir, c.path);
    if (c.content === null) {
      try { unlinkSync(target); } catch { /* not staged */ }
    } else {
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, c.content, 'utf8');
    }
  }
  return dir;
}

/** Run `fn(model)` over the staged project and always remove the staging directory. */
export function withStaged(root, changes, fn) {
  const dir = stageDir(root, changes);
  try {
    return fn(loadProject(dir));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Changes for the views that differ from the project's files (EOL and BOM kept). */
export function viewChanges(root, model) {
  const fresh = renderViews(model);
  return [['todo', PATHS.todo], ['progress', PATHS.progress]].map(([key, path]) => {
    const old = readTextIfExists(abs(root, path));
    return { path, content: old ? serializeText({ ...old, text: fresh[key] }) : fresh[key] };
  });
}

/** Views for the staged changes, then the check findings of the staged project with the views. */
export function finish(root, changes) {
  const views = withStaged(root, changes, (model) => viewChanges(root, model));
  const all = [...changes.filter((c) => !views.some((v) => v.path === c.path)), ...views];
  const check = withStaged(root, all, (model) => checkProject(model));
  return { changes: all, check };
}
