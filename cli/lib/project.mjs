// loadProject: read a ProMa project directory into one immutable model.
// Missing or unreadable files are recorded, never thrown. Files under proma/
// that PROTOCOL §2 / §18 do not name are ignored.
import { readdirSync, existsSync, statSync } from 'node:fs';
import { join, resolve, relative, sep } from 'node:path';
import { PATHS, BLOCK_START_RE, BLOCK, parseLogLine, parseId, TYPES } from './spec.mjs';
import { readText, serializeText } from './text.mjs';
import { parseRecords } from './records.mjs';
import { parseState } from './state.mjs';
import { PromaError } from './errors.mjs';
import { compileExtensionPattern } from './ext-pattern.mjs';

const CORE_FILES = [PATHS.agents, PATHS.protocol, PATHS.state, PATHS.roadmap, PATHS.backlog, PATHS.inbox, PATHS.log, PATHS.extensions];
const VIEW_FILES = [PATHS.todo, PATHS.progress];
const OPTIONAL_FILES = [PATHS.claude, PATHS.gitattributes];
const TYPE_BY_ROLE = { roadmap: 'epic', backlog: 'task', inbox: 'in' };

/** Hard limits: this CLI reads attacker-controlled repos (hooks, pre-commit). */
export const MAX_FILE_BYTES = 2 * 1024 * 1024;
export const MAX_DIR_FILES = 500;
export const MAX_TOTAL_BYTES = 64 * 1024 * 1024;
export const TOO_LARGE = 'file too large (>2 MB)';
const TOTAL_LARGE = 'project too large (>64 MB read in total)';

const posix = (p) => p.split(sep).join('/');
const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function freezeFile(file) {
  return Object.freeze({ ...file, bytes: Buffer.byteLength(serializeText(file), 'utf8') });
}

/**
 * Why the file at `full` must not be read, or null if it may be: too big, or not a
 * regular file (a FIFO or device would block or never end). Missing paths and
 * directories are left to `readText`, which reports them.
 */
export function refusalFor(full) {
  let st;
  try {
    st = statSync(full);
  } catch {
    return null;
  }
  if (st.isDirectory()) return null;
  if (!st.isFile()) return 'not a regular file';
  return st.size > MAX_FILE_BYTES ? TOO_LARGE : null;
}

const bytesRead = (files) => [...files.values()].reduce((sum, f) => sum + f.bytes, 0);

/** Read `rel` into the cache; null if absent or unreadable (recorded once). */
function load(root, rel, files, unreadable) {
  if (files.has(rel)) return files.get(rel);
  if (unreadable.some((u) => u.path === rel)) return null;
  const full = join(root, ...rel.split('/'));
  const refusal = refusalFor(full) ?? (bytesRead(files) > MAX_TOTAL_BYTES ? TOTAL_LARGE : null);
  if (refusal) {
    unreadable.push({ path: rel, message: refusal });
    return null;
  }
  try {
    const file = freezeFile(readText(full));
    files.set(rel, file);
    return file;
  } catch (err) {
    if (!(err instanceof PromaError) || err.code !== 'E_NOT_FOUND') {
      unreadable.push({ path: rel, message: err.message });
    }
    return null;
  }
}

/** The first MAX_DIR_FILES `*.md` files of `relDir` by name; a longer listing is recorded in `unreadable`. */
function listMarkdown(root, relDir, unreadable) {
  let names;
  try {
    names = readdirSync(join(root, ...relDir.split('/')), { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.endsWith('.md'))
      .map((e) => `${relDir}/${e.name}`)
      .sort(byName);
  } catch {
    return [];
  }
  if (names.length > MAX_DIR_FILES) {
    unreadable.push({ path: relDir, message: `directory has more than ${MAX_DIR_FILES} files; only the first ${MAX_DIR_FILES} were read` });
  }
  return names.slice(0, MAX_DIR_FILES);
}

function docOf(root, rel, files, unreadable) {
  const file = load(root, rel, files, unreadable);
  return file ? parseRecords(file.text) : null;
}

function docList(root, relDir, files, unreadable) {
  return listMarkdown(root, relDir, unreadable)
    .map((rel) => ({ file: rel, doc: docOf(root, rel, files, unreadable) }))
    .filter((e) => e.doc !== null);
}

function parseLog(file) {
  if (!file) return { present: false, lines: [] };
  const lines = [];
  file.text.split('\n').forEach((text, i) => {
    if (text.startsWith('- ')) lines.push({ line: i + 1, text, parsed: parseLogLine(text) });
  });
  return { present: true, lines };
}

function parseBlock(file) {
  if (!file) return null;
  const lines = file.text.split('\n');
  const at = lines.findIndex((l) => BLOCK_START_RE.test(l));
  const base = { file: PATHS.agents, ...file, blockLine: null, blockEndLine: null, blockVersion: null, blockStartByte: null };
  if (at < 0) return base;
  const end = lines.findIndex((l, i) => i > at && l.includes(BLOCK.end));
  const before = lines.slice(0, at).join('\n') + (at > 0 ? '\n' : '');
  return {
    ...base,
    blockLine: at + 1,
    blockEndLine: end < 0 ? null : end + 1,
    blockVersion: BLOCK_START_RE.exec(lines[at])[1] ?? null,
    blockStartByte: Buffer.byteLength(serializeText({ text: before, eol: file.eol, bom: file.bom }), 'utf8'),
  };
}

/** The pattern is project text: only the safe grammar of ext-pattern.mjs is ever compiled. */
function compilePattern(prefix, source) {
  const { matcher, error } = compileExtensionPattern(source);
  return { regex: matcher, patternError: error === null ? null : `${prefix}: ${error}` };
}

function registeredPaths(root, entry, unreadable) {
  const target = resolve(root, PATHS.dir, entry.file);
  const rel = posix(relative(resolve(root, PATHS.dir), target));
  if (rel === '' || rel.startsWith('..') || /^[a-zA-Z]:/.test(rel)) return null;
  if (entry.file.endsWith('/')) return listMarkdown(root, `${PATHS.dir}/${rel}`, unreadable);
  return [`${PATHS.dir}/${rel}`];
}

function loadExtensions(root, files, unreadable) {
  const doc = docOf(root, PATHS.extensions, files, unreadable);
  const entries = [];
  const loaded = [];
  const skipped = [];
  const seen = new Set();
  for (const rec of doc ? doc.records : []) {
    const source = rec.values.pattern ?? `${rec.id}-\\d{3,}`;
    const entry = {
      prefix: rec.id, file: rec.values.file ?? null, pattern: source, note: rec.values.note ?? null,
      line: rec.line, ...compilePattern(rec.id, source),
    };
    entries.push(entry);
    const paths = entry.file ? registeredPaths(root, entry, unreadable) : null;
    if (paths === null) {
      skipped.push({ prefix: rec.id, file: entry.file, reason: entry.file ? 'path outside proma/' : 'no file field' });
      continue;
    }
    for (const rel of paths) {
      if (seen.has(rel)) continue;
      seen.add(rel);
      const fdoc = docOf(root, rel, files, unreadable);
      if (fdoc) loaded.push({ file: rel, prefix: rec.id, doc: fdoc });
    }
  }
  return { present: doc !== null, doc, entries, files: loaded, skipped };
}

function vendoredProtocol(file) {
  if (!file) return { present: false, version: null };
  const m = /^<!-- proma-protocol: (\S+) -->/.exec(file.text.split('\n')[0] ?? '');
  return { present: true, version: m ? m[1] : null };
}

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value) && !(value instanceof Map) && !(value instanceof RegExp)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

/**
 * Load the project at `rootDir` (the directory that holds `proma/`).
 * See cli/lib/README.md for the full model shape. Never throws for missing
 * or malformed project files; throws PromaError only if `rootDir` is not a directory.
 */
export function loadProject(rootDir) {
  const root = resolve(rootDir);
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    throw new PromaError('E_ROOT', `not a directory: ${rootDir}`, { path: rootDir });
  }
  const files = new Map();
  const unreadable = [];
  const get = (rel) => load(root, rel, files, unreadable);
  const stateFile = get(PATHS.state);
  const adrs = docList(root, PATHS.decisions, files, unreadable);
  const archive = docList(root, PATHS.archive, files, unreadable);
  const extensions = loadExtensions(root, files, unreadable);
  [...CORE_FILES, ...VIEW_FILES, ...OPTIONAL_FILES].forEach(get);
  const missing = [
    ...CORE_FILES.map((path) => ({ path, role: 'core' })),
    ...VIEW_FILES.map((path) => ({ path, role: 'view' })),
    ...OPTIONAL_FILES.map((path) => ({ path, role: 'optional' })),
  ].filter((m) => !files.has(m.path));
  const doc = (rel) => (files.has(rel) ? parseRecords(files.get(rel).text) : null);
  return deepFreeze({
    root,
    files,
    missing,
    unreadable,
    promaDirExists: existsSync(join(root, PATHS.dir)),
    state: stateFile ? { file: PATHS.state, ...parseState(stateFile.text) } : null,
    roadmap: doc(PATHS.roadmap),
    backlog: doc(PATHS.backlog),
    inbox: doc(PATHS.inbox),
    adrs,
    archive,
    log: parseLog(files.get(PATHS.log) ?? null),
    extensions,
    protocol: vendoredProtocol(files.get(PATHS.protocol) ?? null),
    agentsMd: parseBlock(files.get(PATHS.agents) ?? null),
    claudeMd: files.get(PATHS.claude) ?? null,
    views: { todo: files.get(PATHS.todo) ?? null, progress: files.get(PATHS.progress) ?? null },
  });
}

function entryFor(type, file, live, record) {
  return { type, prefix: parseId(record.id).prefix, id: record.id, record, file, live };
}

function typeFromPrefix(id) {
  const p = parseId(id);
  return p.type && TYPES.includes(p.type) ? p.type : 'unknown';
}

/**
 * Every record of the project, in this order: ROADMAP, BACKLOG, INBOX,
 * decisions/, registered extension files, archive/.
 * `type` is the role of the holding file ('epic' | 'task' | 'in' | 'adr' | 'ext');
 * in archive/ it comes from the ID prefix ('unknown' if it has no core prefix).
 * `prefix` is the ID's own prefix (null if not ID-shaped) so a misplaced record
 * (IN- in BACKLOG) shows type 'task', prefix 'IN'.
 * @returns {{type:string,prefix:string|null,id:string,record:object,file:string,live:boolean}[]}
 */
export function allRecords(model) {
  const out = [];
  const add = (type, file, live, doc) => {
    for (const r of doc ? doc.records : []) out.push(entryFor(type, file, live, r));
  };
  add(TYPE_BY_ROLE.roadmap, PATHS.roadmap, true, model.roadmap);
  add(TYPE_BY_ROLE.backlog, PATHS.backlog, true, model.backlog);
  add(TYPE_BY_ROLE.inbox, PATHS.inbox, true, model.inbox);
  for (const a of model.adrs) add('adr', a.file, true, a.doc);
  for (const e of model.extensions.files) add('ext', e.file, true, e.doc);
  for (const a of model.archive) {
    for (const r of a.doc.records) out.push(entryFor(typeFromPrefix(r.id), a.file, false, r));
  }
  return out;
}

/** Map of id -> every entry of allRecords with that id (more than one means a duplicate). */
export function idIndex(model) {
  const index = new Map();
  for (const e of allRecords(model)) {
    index.set(e.id, [...(index.get(e.id) ?? []), e]);
  }
  return index;
}
