// .gemini/settings.json merge (plan decision D2). Gemini CLI loads only the
// files named in `context.fileName`; naming just AGENTS.md would stop an
// existing GEMINI.md from loading, so ProMa keeps both. The merge never
// overwrites a file it cannot fully parse (JSONC), and `unmergeGemini` undoes
// exactly what was added, using a small install record.
import { serializeText, normalizeEol } from './text.mjs';

export const SETTINGS_PATH = '.gemini/settings.json';
export const INSTALL_RECORD_PATH = 'proma/.install.json';
export const GEMINI_ENTRIES = Object.freeze(['AGENTS.md', 'GEMINI.md']);

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isStringList = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string');
const sameList = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]);

const MANUAL = `add this to ${SETTINGS_PATH} by hand: "context": { "fileName": ["AGENTS.md", "GEMINI.md"] }`;
const invalid = (message) => ({ status: 'invalid', content: null, message });

function parseObject(file) {
  try {
    const value = JSON.parse(file.text);
    return isObject(value) ? { value } : { error: 'the top level is not a JSON object' };
  } catch (err) {
    return { error: `it is not strict JSON (${err.message}); comments and trailing commas are not supported here` };
  }
}

function indentOf(text) {
  const m = /^([ \t]+)"/m.exec(text);
  return m ? m[1] : 2;
}

function render(file, value) {
  const base = file ?? { text: '', eol: '\n', bom: false };
  const final = file && !file.text.endsWith('\n') && file.text !== '' ? '' : '\n';
  const text = `${JSON.stringify(value, null, indentOf(base.text))}${final}`;
  return serializeText({ text, eol: base.eol, bom: base.bom });
}

/** Normalise `context.fileName` to a list; null when the shape is unsupported. */
function currentNames(context) {
  const name = context.fileName;
  if (name === undefined) return [];
  if (typeof name === 'string') return [name];
  return isStringList(name) ? name : null;
}

/**
 * Plan the merge. `file` is a readText() result or null (no settings file).
 * Returns { status: 'create'|'update'|'noop'|'invalid', content, message?, names?, original? }
 * (`names` is the list written; `original` the previous `fileName` value).
 */
export function mergeGemini(file) {
  const parsed = file ? parseObject(file) : { value: {} };
  if (parsed.error) return invalid(`${SETTINGS_PATH}: ${parsed.error}; not modified. To enable AGENTS.md in Gemini CLI, ${MANUAL}.`);
  const root = parsed.value;
  if (root.context !== undefined && !isObject(root.context)) return invalid(`${SETTINGS_PATH}: "context" is not an object; not modified. ${MANUAL}.`);
  const context = root.context ?? {};
  const names = currentNames(context);
  if (names === null) return invalid(`${SETTINGS_PATH}: context.fileName is neither a string nor a list of strings; not modified. ${MANUAL}.`);
  const missing = GEMINI_ENTRIES.filter((e) => !names.includes(e));
  if (file && missing.length === 0 && Array.isArray(context.fileName)) return { status: 'noop', content: null };
  const next = [...names, ...missing];
  const value = { ...root, context: { ...context, fileName: next } };
  return { status: file ? 'update' : 'create', content: render(file, value), names: next };
}

/** The install-record entry describing what `mergeGemini` changed (null when nothing changed). */
export function recordFromMerge(before, merge) {
  if (!merge.names) return null;
  const root = before ? JSON.parse(before.text) : {};
  const context = isObject(root.context) ? root.context : null;
  return {
    createdFile: before === null,
    hadContext: context !== null,
    hadFileName: context !== null && context.fileName !== undefined,
    original: context?.fileName,
    written: merge.names,
  };
}

function restoreOriginal(context, record) {
  const rest = { ...context };
  if (record.hadFileName) rest.fileName = record.original;
  else delete rest.fileName;
  return rest;
}

function stripEntries(context) {
  const names = currentNames(context) ?? [];
  const kept = names.filter((n) => !GEMINI_ENTRIES.includes(n));
  const rest = { ...context };
  if (kept.length > 0) rest.fileName = kept;
  else delete rest.fileName;
  return rest;
}

/**
 * Undo the merge. With a matching `record` the original value is restored
 * exactly; otherwise (no record, or the user edited the list since) only the
 * AGENTS.md and GEMINI.md entries are removed. Empty `context` objects the
 * merge created, and a settings file ProMa created, are removed.
 * Returns { status: 'update'|'delete'|'noop'|'invalid', content, message? }.
 */
export function unmergeGemini(file, record) {
  const parsed = parseObject(file);
  if (parsed.error) return invalid(`${SETTINGS_PATH}: ${parsed.error}; not modified. Remove "AGENTS.md" (and "GEMINI.md" if ProMa added it) from context.fileName by hand.`);
  const root = parsed.value;
  if (!isObject(root.context) || root.context.fileName === undefined) return { status: 'noop', content: null };
  const exact = record && sameList(root.context.fileName, record.written);
  const context = exact ? restoreOriginal(root.context, record) : stripEntries(root.context);
  const next = { ...root, context };
  if (Object.keys(context).length === 0 && !(exact && record.hadContext)) delete next.context;
  if (Object.keys(next).length === 0 && record?.createdFile) return { status: 'delete', content: null };
  return { status: 'update', content: render(file, next) };
}

// --- install record (proma/.install.json) -------------------------------------

/** Parse the record; anything unusable yields {}. */
export function parseInstallRecord(text) {
  if (typeof text !== 'string') return {};
  try {
    const value = JSON.parse(normalizeEol(text));
    return isObject(value) ? value : {};
  } catch {
    return {};
  }
}

/** Serialize a record (stable, LF, trailing newline). */
export function serializeInstallRecord(record) {
  return `${JSON.stringify(record, null, 2)}\n`;
}
