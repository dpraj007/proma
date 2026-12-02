// Document-structure rules: parser errors, stray headings, record placement,
// custom prefixes and the EXTENSIONS registry (§2, §3, §18, App. B).
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PATHS, RULE_NAMES, TYPE_INFO, CUSTOM_PREFIX_RE, CORE_PREFIXES, FIELDS, parseId } from '../spec.mjs';
import { parseRecords } from '../records.mjs';
import { readText } from '../text.mjs';
import { finding } from './finding.mjs';
import { baseName } from './context.mjs';

const CORE_DOCS = [['roadmap', PATHS.roadmap], ['backlog', PATHS.backlog], ['inbox', PATHS.inbox]];

function docsOf(model) {
  const core = CORE_DOCS.filter(([key]) => model[key]).map(([key, file]) => ({ file, doc: model[key], core: true }));
  const registry = model.extensions.doc ? [{ file: PATHS.extensions, doc: model.extensions.doc, core: false }] : [];
  return [
    ...core,
    ...model.adrs.map((a) => ({ ...a, core: false })),
    ...model.archive.map((a) => ({ ...a, core: false })),
    ...model.extensions.files.map((e) => ({ file: e.file, doc: e.doc, core: false })),
    ...registry,
  ];
}

/** Errors found by the record parser: malformed-record and duplicate-key. */
export function parserErrors({ model }) {
  return docsOf(model).flatMap(({ file, doc }) => doc.errors.map((e) => finding(
    RULE_NAMES.includes(e.rule) ? e.rule : 'malformed-record', file, e.line, e.message,
  )));
}

/** status-section and unmigrated-content: `##` headings (§3, App. B), including STATE. */
export function sectionHeadings({ model }) {
  const isUnmigrated = (s) => /^Unmigrated\b/.test(s.title);
  const core = docsOf(model).filter((d) => d.core).flatMap(({ file, doc }) => doc.sections.map((s) => (isUnmigrated(s)
    ? finding('unmigrated-content', file, s.line, 'Unmigrated section')
    : finding('status-section', file, s.line, `unexpected ## heading: ## ${s.title}`))));
  const state = (model.state?.sections ?? []).filter(isUnmigrated)
    .map((s) => finding('unmigrated-content', PATHS.state, s.line, 'Unmigrated section'));
  return [...core, ...state];
}

function extPrefixOf(model, file) {
  return model.extensions.files.find((e) => e.file === file)?.prefix;
}

function misplaced(model, e) {
  if (e.prefix === null) return null;
  const name = baseName(e.file);
  if (!e.live) return e.type === 'adr' ? `${e.id} (an ADR) in archive/${name}` : null;
  if (e.type === 'ext') return extPrefixOf(model, e.file) === e.prefix ? null : `${e.id} in ${name}`;
  return TYPE_INFO[e.type]?.prefix === e.prefix ? null : `${e.id} in ${name}`;
}

/** record-in-wrong-file (§2). */
export function placement({ model, entries }) {
  return entries.flatMap((e) => {
    const message = misplaced(model, e);
    return message ? [finding('record-in-wrong-file', e.file, e.record.line, message)] : [];
  });
}

/** bad-id for extension records that do not follow their registered pattern (§7, §18). */
export function extensionIds({ model, entries }) {
  return entries.filter((e) => e.type === 'ext').flatMap((e) => {
    const entry = model.extensions.entries.find((x) => x.prefix === extPrefixOf(model, e.file));
    const ok = e.prefix !== null && (!entry?.regex || entry.regex.test(e.id));
    return ok ? [] : [finding('bad-id', e.file, e.record.line, `${e.id} does not match ${entry?.pattern ?? 'an ID pattern'}`)];
  });
}

const unregistered = (registered, id) => {
  const p = parseId(id);
  return p.kind === 'custom' && !registered.has(p.prefix);
};

function scanUnlisted(model, dir, depth) {
  let names = [];
  try {
    names = readdirSync(join(model.root, ...dir.split('/')), { withFileTypes: true });
  } catch {
    return [];
  }
  return names.flatMap((n) => {
    const rel = `${dir}/${n.name}`;
    if (n.isDirectory()) return depth > 0 ? scanUnlisted(model, rel, depth - 1) : [];
    return n.name.endsWith('.md') && !model.files.has(rel) ? [rel] : [];
  });
}

function unlistedRecords(model) {
  return scanUnlisted(model, PATHS.dir, 3).flatMap((file) => {
    try {
      return parseRecords(readText(join(model.root, ...file.split('/'))).text).records.map((record) => ({ file, record }));
    } catch {
      return [];
    }
  });
}

/** unregistered-prefix (§18), in loaded files and in unregistered files under proma/. */
export function unregisteredPrefixes({ model, entries, registered }) {
  const loaded = entries.map((e) => ({ file: e.file, record: e.record }));
  return [...loaded, ...unlistedRecords(model)]
    .filter(({ record }) => unregistered(registered, record.id))
    .map(({ file, record }) => finding('unregistered-prefix', file, record.line, record.id));
}

function registryRecord(model, rec) {
  const entry = model.extensions.entries.find((e) => e.line === rec.line);
  const known = Object.keys(FIELDS.extension);
  const prefixOk = CUSTOM_PREFIX_RE.test(rec.id) && !CORE_PREFIXES.includes(rec.id);
  return [
    ...(prefixOk ? [] : [finding('bad-id', PATHS.extensions, rec.line, `${rec.id} is not a custom prefix ([A-Z]{2,6}, not a core prefix)`)]),
    ...(rec.values.file ? [] : [finding('missing-field', PATHS.extensions, rec.line, `${rec.id} missing file`)]),
    ...rec.fields.filter((f) => !known.includes(f.key))
      .map((f) => finding('unknown-field', PATHS.extensions, f.line, f.key)),
    ...(entry?.patternError ? [finding('malformed-record', PATHS.extensions, rec.line, `invalid pattern: ${entry.patternError}`)] : []),
    ...(model.extensions.skipped.some((s) => s.prefix === rec.id && s.file)
      ? [finding('malformed-record', PATHS.extensions, rec.line, `${rec.id} file is outside proma/`)] : []),
  ];
}

/** The EXTENSIONS.md registry records (§18). */
export function registry({ model }) {
  return (model.extensions.doc?.records ?? []).flatMap((rec) => registryRecord(model, rec));
}
