// `proma uninstall` planning: the inverse of init, limited to what init ADDED
// (proma/.install.json). It removes the AGENTS.md block, the `@AGENTS.md` lines
// init added (a pre-existing line is the user's), the Gemini settings entries
// ProMa added, the vendored PROTOCOL.md and a pre-commit hook init installed.
// State files stay unless --purge --yes. The `.gitattributes` merge line and the
// `.gitignore` backup line stay too, because LOG.md and the backups stay (§16);
// they go only with --purge and only when init added them.
// Originals that are edited (a hand-edited block, the Gemini settings) are copied
// to proma/.backup/<stamp>/ first.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PATHS, GITATTRIBUTES_LINE } from './spec.mjs';
import { serializeText } from './text.mjs';
import {
  IMPORT_LINE, findBlock, removeBlock, removeLine, blockHash, knownHashes, writeEntry, mergeChanges, NO_CHANGES, importLinkVerdict,
} from './inject.mjs';
import { SETTINGS_PATH, unmergeGemini } from './gemini-settings.mjs';
import { INSTALL_RECORD_PATH, parseInstallRecord, serializeInstallRecord, wasAdded } from './install-record.mjs';
import { GITIGNORE_PATH, GITIGNORE_LINE } from './fsx-backup.mjs';
import { linkInfo } from './fsx-safe.mjs';
import { assertWritable } from './guard.mjs';
import { loadProject } from './project.mjs';
import { readIf, HOOK_PATH } from './init.mjs';
import { isInstalledHook } from './precommit.mjs';

const GEMINI_MD = 'GEMINI.md';
const rm = (path) => ({ path, content: null });

/** Rewrite `path` with `text`, or delete it when nothing but whitespace is left. */
function rewrite(path, file, text, backup = false) {
  if (text.trim() === '') return { ...NO_CHANGES, files: [rm(path)] };
  return { ...NO_CHANGES, files: [writeEntry(path, serializeText({ ...file, text }), backup ? file : null)] };
}

function agentsRemoval(root) {
  const file = readIf(root, PATHS.agents);
  const found = file ? findBlock(file.text) : null;
  if (!found) return NO_CHANGES;
  if (found.unterminated) return { ...NO_CHANGES, warnings: [`${PATHS.agents}: unterminated PROMA block; remove it by hand.`] };
  const edited = !knownHashes().has(blockHash(file.text.slice(found.start, found.end)));
  return rewrite(PATHS.agents, file, removeBlock(file.text), edited);
}

function importRemoval(root, path, prior) {
  const file = readIf(root, path);
  if (!file || importLinkVerdict(root, path)) return NO_CHANGES;
  const found = findBlock(file.text);
  const unblocked = found && !found.unterminated ? removeBlock(file.text) : file.text;
  const text = wasAdded(prior, `import:${path}`) ? removeLine(unblocked, IMPORT_LINE) : unblocked;
  return text === file.text ? NO_CHANGES : rewrite(path, file, text);
}

function gitattributesRemoval(root, prior, purge) {
  const file = readIf(root, PATHS.gitattributes);
  if (!purge || !wasAdded(prior, 'gitattributes') || !file || !file.text.split('\n').some((l) => l.trim() === GITATTRIBUTES_LINE)) return NO_CHANGES;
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
  return { changes: { ...NO_CHANGES, files: [writeEntry(SETTINGS_PATH, un.content, file)] }, removeDirs: [] };
}

/** The ignore line for proma/.backup/, removed only with --purge (the backups live in the kept state). */
function gitignoreRemoval(root, prior, purge) {
  const file = readIf(root, GITIGNORE_PATH);
  if (!purge || !wasAdded(prior, 'gitignore') || !file) return NO_CHANGES;
  const text = removeLine(file.text, GITIGNORE_LINE);
  return text === file.text ? NO_CHANGES : rewrite(GITIGNORE_PATH, file, text);
}

/** The install record after uninstall: gone with --purge, else only what stays in place (kept lines). */
function recordChange(root, prior, purge) {
  const existing = readIf(root, INSTALL_RECORD_PATH);
  const kept = purge ? {} : Object.fromEntries(['gitattributes', 'gitignore'].filter((k) => prior[k] === true).map((k) => [k, true]));
  if (Object.keys(kept).length === 0) return { ...NO_CHANGES, files: [rm(INSTALL_RECORD_PATH)] };
  const content = serializeInstallRecord(kept);
  return existing && existing.text === content ? NO_CHANGES : { ...NO_CHANGES, files: [{ path: INSTALL_RECORD_PATH, content }] };
}

function hookRemoval(root) {
  const hook = readIf(root, HOOK_PATH);
  return hook && isInstalledHook(serializeText(hook)) ? { ...NO_CHANGES, files: [rm(HOOK_PATH)] } : NO_CHANGES;
}

/**
 * Root-relative POSIX paths of every file under `rel`, its directories (deepest first) and the
 * symlinks or junctions met on the way. A link is never followed or listed as a file to delete.
 */
function walk(root, rel) {
  const files = [];
  const dirs = [];
  const links = [];
  const visit = (dir) => {
    for (const entry of readdirSync(join(root, ...dir.split('/')), { withFileTypes: true })) {
      const path = `${dir}/${entry.name}`;
      if (entry.isSymbolicLink()) links.push(path);
      else if (entry.isDirectory()) { visit(path); dirs.push(path); } else files.push(path);
    }
  };
  if (linkInfo(root, rel).link) return { files, dirs, links: [rel] };
  try { visit(rel); } catch { return { files: [], dirs: [], links }; }
  return { files, dirs, links };
}

function linkError(links) {
  const list = links.map((l) => `  ${l}`).join('\n');
  return `--purge will not follow symlinks or junctions, and proma/ contains ${links.length}:\n${list}\nRemove the link itself (not its target) and run again. Nothing was changed.`;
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
  if (!opts.purge && existsSync(join(root, ...PATHS.state.split('/')))) assertWritable(loadProject(root));
  const prior = parseInstallRecord(readIf(root, INSTALL_RECORD_PATH)?.text);
  const gemini = geminiRemoval(root, prior.gemini ?? null);
  const tree = opts.purge ? walk(root, 'proma') : { files: [], dirs: [], links: [] };
  if (tree.links.length > 0) return { error: linkError(tree.links) };
  if (opts.purge && tree.files.length > 0 && !opts.yes) return { error: purgeError(tree.files) };
  const merged = mergeChanges(
    agentsRemoval(root),
    importRemoval(root, PATHS.claude, prior),
    importRemoval(root, GEMINI_MD, prior),
    gitattributesRemoval(root, prior, opts.purge),
    gemini.changes,
    gitignoreRemoval(root, prior, opts.purge),
    hookRemoval(root),
    recordChange(root, prior, opts.purge),
    { ...NO_CHANGES, files: [rm(PATHS.protocol), ...tree.files.map(rm)] },
  );
  const removeDirs = [...gemini.removeDirs, ...tree.dirs, ...(opts.purge ? ['proma'] : [])];
  return { ...merged, files: dedupe(merged.files), executable: [], removeDirs };
}
