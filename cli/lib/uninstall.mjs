// `proma uninstall` planning: the inverse of init. Removes the AGENTS.md block,
// the `@AGENTS.md` lines, the Gemini settings entries ProMa added, the vendored
// PROTOCOL.md, the install record, the .gitattributes line and a pre-commit
// hook that init installed. State files stay unless --purge --yes.
// No .bak files are made, except when the removed block had been hand-edited.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PATHS, GITATTRIBUTES_LINE } from './spec.mjs';
import { serializeText } from './text.mjs';
import {
  IMPORT_LINE, findBlock, removeBlock, removeLine, blockHash, knownHashes, backupEntry, mergeChanges, NO_CHANGES,
} from './inject.mjs';
import {
  SETTINGS_PATH, INSTALL_RECORD_PATH, unmergeGemini, parseInstallRecord,
} from './gemini-settings.mjs';
import { readIf, HOOK_PATH, HOOK_CONTENT } from './init.mjs';

const GEMINI_MD = 'GEMINI.md';
const rm = (path) => ({ path, content: null });

/** Rewrite `path` with `text`, or delete it when nothing but whitespace is left. */
function rewrite(path, file, text, backup = false) {
  if (text.trim() === '') return { ...NO_CHANGES, files: [rm(path)] };
  const files = [{ path, content: serializeText({ ...file, text }) }, ...(backup ? [backupEntry(path, file)] : [])];
  return { ...NO_CHANGES, files };
}

function agentsRemoval(root) {
  const file = readIf(root, PATHS.agents);
  const found = file ? findBlock(file.text) : null;
  if (!found) return NO_CHANGES;
  if (found.unterminated) return { ...NO_CHANGES, warnings: [`${PATHS.agents}: unterminated PROMA block; remove it by hand.`] };
  const edited = !knownHashes().has(blockHash(file.text.slice(found.start, found.end)));
  return rewrite(PATHS.agents, file, removeBlock(file.text), edited);
}

function importRemoval(root, path) {
  const file = readIf(root, path);
  if (!file) return NO_CHANGES;
  const found = findBlock(file.text);
  const unblocked = found && !found.unterminated ? removeBlock(file.text) : file.text;
  const text = removeLine(unblocked, IMPORT_LINE);
  return text === file.text ? NO_CHANGES : rewrite(path, file, text);
}

function gitattributesRemoval(root) {
  const file = readIf(root, PATHS.gitattributes);
  if (!file || !file.text.split('\n').some((l) => l.trim() === GITATTRIBUTES_LINE)) return NO_CHANGES;
  return rewrite(PATHS.gitattributes, file, removeLine(file.text, GITATTRIBUTES_LINE));
}

/** Gemini settings change set; `removeDirs` lists directories to prune when the file goes. */
function geminiRemoval(root, record) {
  const file = readIf(root, SETTINGS_PATH);
  if (!file) return { changes: NO_CHANGES, removeDirs: [] };
  const un = unmergeGemini(file, record);
  if (un.status === 'invalid') return { changes: { ...NO_CHANGES, warnings: [un.message] }, removeDirs: [] };
  if (un.status === 'delete') return { changes: { ...NO_CHANGES, files: [rm(SETTINGS_PATH)] }, removeDirs: ['.gemini'] };
  if (un.status === 'noop') return { changes: NO_CHANGES, removeDirs: [] };
  return { changes: { ...NO_CHANGES, files: [{ path: SETTINGS_PATH, content: un.content }, backupEntry(SETTINGS_PATH, file)] }, removeDirs: [] };
}

function hookRemoval(root) {
  const hook = readIf(root, HOOK_PATH);
  return hook && serializeText(hook) === HOOK_CONTENT ? { ...NO_CHANGES, files: [rm(HOOK_PATH)] } : NO_CHANGES;
}

/** Root-relative POSIX paths of every file under `rel`, plus its directories (deepest first). */
function walk(root, rel) {
  const files = [];
  const dirs = [];
  const visit = (dir) => {
    for (const entry of readdirSync(join(root, ...dir.split('/')), { withFileTypes: true })) {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) { visit(path); dirs.push(path); } else files.push(path);
    }
  };
  try { visit(rel); } catch { return { files: [], dirs: [] }; }
  return { files, dirs };
}

const dedupe = (files) => [...new Map(files.map((f) => [f.path, f])).values()];

function purgeError(files) {
  const list = files.map((f) => `  ${f}`).join('\n');
  return `--purge would delete proma/ and everything in it (${files.length} files):\n${list}\nRe-run with --purge --yes to confirm. Nothing was changed.`;
}

/**
 * Plan `proma uninstall`. `opts`: { purge, yes }. Returns { error } (purge
 * without --yes) or { files, warnings, notes, executable, removeDirs }.
 */
export function planUninstall(root, opts) {
  const record = parseInstallRecord(readIf(root, INSTALL_RECORD_PATH)?.text).gemini ?? null;
  const gemini = geminiRemoval(root, record);
  const tree = opts.purge ? walk(root, 'proma') : { files: [], dirs: [] };
  if (opts.purge && tree.files.length > 0 && !opts.yes) return { error: purgeError(tree.files) };
  const merged = mergeChanges(
    agentsRemoval(root),
    importRemoval(root, PATHS.claude),
    importRemoval(root, GEMINI_MD),
    gitattributesRemoval(root),
    gemini.changes,
    hookRemoval(root),
    { ...NO_CHANGES, files: [rm(PATHS.protocol), rm(INSTALL_RECORD_PATH), ...tree.files.map(rm)] },
  );
  const removeDirs = [...gemini.removeDirs, ...tree.dirs, ...(opts.purge ? ['proma'] : [])];
  return { ...merged, files: dedupe(merged.files), executable: [], removeDirs };
}
