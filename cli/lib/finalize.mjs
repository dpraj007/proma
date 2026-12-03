// finalize-ids planner (PROTOCOL §7, §17): turn provisional IDs (TASK/IN/ADR-<slug>-<n>),
// minted by unattended agents on a branch, into final IDs after the merge.
// planFinalize is pure: it reads a loaded project model and returns the mapping and the
// full write set (rewritten files, the ADR rename as delete + create, re-rendered views,
// `finalized` LOG lines). The command writes it through fsx.writeAll.
import { posix } from 'node:path';
import { isValidDate } from './clock.mjs';
import { nextId } from './ids.mjs';
import { appendLogLines } from './log.mjs';
import { allRecords } from './project.mjs';
import { parseRecords } from './records.mjs';
import { renderViews } from './render.mjs';
import {
  CORE_PREFIXES, ID_PATTERNS, PATHS, formatId, parseAdrFilename, parseId, parseLogLine,
} from './spec.mjs';
import { parseState, setFlags, sortFlags } from './state.mjs';
import { newText, serializeText } from './text.mjs';

const PREFIXES = CORE_PREFIXES.filter((p) => ID_PATTERNS[p].provisional !== null);
const NO_DATE = '9999-12-31';
const FINALIZED = 'finalized';
const FENCE_OPEN_RE = /^ {0,3}(`{3,}|~{3,})/;
const SKIP_PATHS = new Set([PATHS.protocol, PATHS.todo, PATHS.progress]);
// A whole provisional ID: not glued to a longer word, number or hyphenated token on either side.
const TOKEN_RE = new RegExp(
  `(?<![A-Za-z0-9_-])(?:${PREFIXES.join('|')})-[a-z][a-z0-9]{0,11}-[1-9]\\d*(?![A-Za-z0-9_]|-[A-Za-z0-9])`, 'g');

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const underProma = (path) => path.startsWith(`${PATHS.dir}/`);

/**
 * True when `line` closes a fence of `len` x `ch`: up to 3 spaces, a run of at least `len` of `ch`,
 * then only blanks. A plain scan (no RegExp built per line); a line that cannot hold the run is rejected in O(1).
 */
function closesFence(line, ch, len) {
  let at = 0;
  while (at < 3 && line[at] === ' ') at += 1;
  if (line.length - at < len || line[at + len - 1] !== ch) return false;
  while (line[at] === ch) at += 1;
  for (; at < line.length; at += 1) {
    if (line[at] !== ' ' && line[at] !== '\t') return false;
  }
  return true;
}

/**
 * Per line: true inside a fenced code block (``` or ~~~) and on its fence lines. Same fence rules
 * as the record parser (§2): an unclosed fence runs to the end of the text.
 * @param {string[]} lines
 * @returns {boolean[]}
 */
export function fencedMask(lines) {
  let fence = null;
  return lines.map((line) => {
    if (fence) {
      if (closesFence(line, fence.ch, fence.len)) fence = null;
      return true;
    }
    const open = FENCE_OPEN_RE.exec(line);
    if (!open) return false;
    fence = { ch: open[1][0], len: open[1].length };
    return true;
  });
}

/**
 * Replace whole provisional IDs in LF `text` using `idMap` (Map from -> to) in a single pass.
 * Lines inside fenced code blocks are left verbatim; inline code spans and HTML comments are
 * rewritten. `skip(line)` exempts further lines. Provisional IDs absent from `idMap` stay
 * and are listed in `unmapped`.
 * @returns {{ text: string, unmapped: string[] }}
 */
export function rewriteIds(text, idMap, skip = () => false) {
  const unmapped = new Set();
  const swap = (id) => {
    if (idMap.has(id)) return idMap.get(id);
    unmapped.add(id);
    return id;
  };
  const lines = text.split('\n');
  const fenced = fencedMask(lines);
  const out = lines.map((line, i) => (fenced[i] || skip(line) ? line : line.replace(TOKEN_RE, swap)));
  return { text: out.join('\n'), unmapped: [...unmapped] };
}

// ---- mapping -------------------------------------------------------------------------------
/** Provisional records (live and archive) in assignment order: prefix, opened, file, n, slug, line. */
function provisionalRecords(model) {
  const entries = allRecords(model);
  const fileRank = new Map();
  entries.forEach((e) => { if (!fileRank.has(e.file)) fileRank.set(e.file, fileRank.size); });
  return entries
    .map((e) => ({ e, p: parseId(e.id) }))
    .filter(({ p }) => p.kind === 'provisional' && PREFIXES.includes(p.prefix))
    .map(({ e, p }) => ({
      id: e.id, prefix: p.prefix, n: p.n, slug: p.slug, file: e.file, line: e.record.line,
      rank: fileRank.get(e.file), opened: isValidDate(e.record.values.opened) ? e.record.values.opened : NO_DATE,
    }))
    .sort((a, b) => PREFIXES.indexOf(a.prefix) - PREFIXES.indexOf(b.prefix)
      || cmp(a.opened, b.opened) || a.rank - b.rank || a.n - b.n || cmp(a.slug, b.slug) || a.line - b.line);
}

/** Assign consecutive final IDs per prefix from nextId(model, prefix). */
function assign(model, records) {
  const used = new Set();
  const given = new Map();
  const mapping = [];
  const warnings = [];
  records.forEach((r) => {
    if (used.has(r.id)) {
      warnings.push(`${r.id} is used by more than one record (${r.file}:${r.line}); only the first is renumbered`);
      return;
    }
    used.add(r.id);
    const base = parseId(nextId(model, r.prefix)).number;
    const count = given.get(r.prefix) ?? 0;
    given.set(r.prefix, count + 1);
    mapping.push({ from: r.id, to: formatId(r.prefix, base + count), file: r.file });
  });
  return { mapping, warnings };
}

// ---- file rewriting ------------------------------------------------------------------------
const isFinalizedLine = (line) => parseLogLine(line)?.event === FINALIZED;

/** Re-sort `## Flags` when renumbering changed the ID order (§5); the text is returned as is otherwise. */
function resortFlags(text) {
  const entries = parseState(text).flags.entries.map(({ color, id, reason }) => ({ color, id, reason }));
  const sorted = sortFlags(entries);
  return sorted.every((f, i) => f.id === entries[i].id) ? text : setFlags(text, sorted);
}

/** Rewritten text of every file the finalizer owns: proma/ minus PROTOCOL.md and the derived views. */
function rewriteFiles(model, idMap) {
  return [...model.files]
    .filter(([path]) => underProma(path) && !SKIP_PATHS.has(path))
    .map(([path, file]) => {
      const done = rewriteIds(file.text, idMap, path === PATHS.log ? isFinalizedLine : undefined);
      return { path, file, text: path === PATHS.state ? resortFlags(done.text) : done.text, unmapped: done.unmapped };
    });
}

/** New path of each ADR file whose name carries a mapped provisional ID, plus a warning per file that cannot be renamed. */
function planRenames(model, idMap) {
  const renames = new Map();
  const warnings = [];
  model.adrs.forEach(({ file, doc }) => {
    const parsed = parseAdrFilename(posix.basename(file));
    if (parsed && idMap.has(parsed.id)) {
      renames.set(file, posix.join(posix.dirname(file), `${idMap.get(parsed.id)}-${parsed.slug}.md`));
      return;
    }
    const stray = doc.records.find((r) => idMap.has(r.id));
    if (stray) warnings.push(`ADR file ${file} does not carry the ID ${stray.id}; not renamed`);
  });
  return { renames, warnings };
}

function withLog(files, mapping, { date, agent }) {
  if (!date || !agent) return files;
  const entries = mapping.map((m) => ({ date, agent, subject: m.to, event: FINALIZED, text: `was ${m.from}` }));
  return files.map((f) => (f.path === PATHS.log ? { ...f, text: appendLogLines(f.text, entries) } : f));
}

function fileChanges(files, renames) {
  return files.flatMap((f) => {
    const target = renames.get(f.path) ?? f.path;
    if (target === f.path && f.text === f.file.text) return [];
    const content = serializeText({ ...f.file, text: f.text });
    return target === f.path ? [{ path: f.path, content }] : [{ path: f.path, content: null }, { path: target, content }];
  });
}

// ---- views ---------------------------------------------------------------------------------
function parseLogText(text) {
  const lines = text.split('\n').flatMap((t, i) => (t.startsWith('- ') ? [{ line: i + 1, text: t, parsed: parseLogLine(t) }] : []));
  return { present: true, lines };
}

/** The model as it will be after the write set: parsed from the new texts. */
function nextModel(model, files, renames) {
  const texts = new Map(files.map((f) => [f.path, f.text]));
  const doc = (path) => (texts.has(path) ? parseRecords(texts.get(path)) : null);
  const relist = (list) => list
    .map(({ file }) => ({ file: renames.get(file) ?? file, doc: doc(file) }))
    .sort((a, b) => cmp(a.file, b.file));
  return {
    ...model,
    state: model.state && { file: PATHS.state, ...parseState(texts.get(PATHS.state)) },
    roadmap: model.roadmap && doc(PATHS.roadmap),
    backlog: model.backlog && doc(PATHS.backlog),
    inbox: model.inbox && doc(PATHS.inbox),
    adrs: relist(model.adrs),
    archive: relist(model.archive),
    log: texts.has(PATHS.log) ? parseLogText(texts.get(PATHS.log)) : model.log,
  };
}

function viewChanges(model, files, renames) {
  const fresh = renderViews(nextModel(model, files, renames));
  return [['todo', PATHS.todo], ['progress', PATHS.progress]].flatMap(([key, path]) => {
    const current = model.views[key];
    if (current && current.text === fresh[key]) return [];
    return [{ path, content: serializeText(current ? { ...current, text: fresh[key] } : newText(fresh[key])) }];
  });
}

/**
 * Plan the finalization. Pure: nothing is read from disk or written.
 * `opts.date` and `opts.agent` (both) switch on one `finalized` LOG line per mapping entry.
 * @param {object} model loadProject() result
 * @param {{ date?: string, agent?: string }} [opts]
 * @returns {{ mapping: {from:string,to:string,file:string}[], changes: {path:string,content:string|null}[], warnings: string[] }}
 */
export function planFinalize(model, opts = {}) {
  const { mapping, warnings: dupes } = assign(model, provisionalRecords(model));
  if (mapping.length === 0) return { mapping: [], changes: [], warnings: [] };
  const idMap = new Map(mapping.map((m) => [m.from, m.to]));
  const { renames, warnings: renameWarnings } = planRenames(model, idMap);
  const rewritten = rewriteFiles(model, idMap);
  const files = withLog(rewritten, mapping, opts);
  const unknown = [...new Set(rewritten.flatMap((f) => f.unmapped))]
    .map((id) => `${id} is referenced but has no record; left unchanged`);
  const changes = [...fileChanges(files, renames), ...viewChanges(model, files, renames)]
    .sort((a, b) => cmp(a.path, b.path));
  return { mapping, changes, warnings: [...dupes, ...renameWarnings, ...unknown] };
}
