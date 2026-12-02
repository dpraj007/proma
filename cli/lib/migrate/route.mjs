// Parse the v1 record files and route every record to its v2 type by ID
// prefix, wherever it was filed; everything else is kept verbatim.
import { ARCHIVE_NAME_RE } from '../spec.mjs';
import { parseV1, recordsOf } from './v1.mjs';
import { mapEpic } from './epics.mjs';
import { mapTask } from './tasks.mjs';
import { mapInbox } from './inbox.mjs';
import { mapAdr, applyIndex } from './adrs.mjs';
import { parseArchiveFile, parseArchiveReadme } from './archive.mjs';
import { mapExtensions } from './extensions.mjs';
import { emptyModel } from './reconcile.mjs';
import { mergeReports, rep, verbatim, isHr, isFiller, trimBlank, firstDate, emptyReport } from './util.mjs';

const MAPPERS = { EPIC: mapEpic, TASK: mapTask, IN: mapInbox };
const KEY = { EPIC: 'epics', TASK: 'tasks', IN: 'ins' };
const FILE_OF = { ROADMAP: 'roadmap', BACKLOG: 'backlog', INBOX: 'inbox' };

/** Non-filler prose of a section, as a verbatim block (or null). */
function proseBlock(name, section) {
  const lines = trimBlank(section.text).filter((l) => !isHr(l) && !isFiller(l));
  return lines.length > 0 ? verbatim(`${name} ## ${section.title ?? '(top)'} (text)`, lines) : null;
}

const sectionNote = (name, s) => rep('dropped', `${name} ## ${s.title}`, 'status section heading dropped (status wins over section)');

/** Route one v1 record file into the model. Returns the new model and the file's preamble. */
function routeFile(m, name, text, skipTitle) {
  if (!text) return { m, lead: [] };
  const parsed = parseV1(text);
  const key = FILE_OF[name.replace('.md', '')];
  let out = m;
  for (const s of parsed.sections) {
    if (skipTitle && s.title === skipTitle) continue;
    const prose = proseBlock(name, s);
    if (prose) out = { ...out, unmig: { ...out.unmig, [key]: [...out.unmig[key], prose] }, report: mergeReports(out.report, rep('unmigrated', `${name} ## ${s.title}`, 'prose kept verbatim under ## Unmigrated')) };
    if (s.title) out = { ...out, report: mergeReports(out.report, sectionNote(name, s)) };
  }
  for (const rec of recordsOf(parsed).filter((r) => !skipTitle || r.section !== skipTitle)) out = routeRecord(out, { ...rec, file: name }, key);
  return { m: out, lead: parsed.lead };
}

function routeRecord(m, rec, key) {
  const prefix = rec.id.split('-')[0];
  const mapper = MAPPERS[prefix];
  if (!mapper) {
    const block = verbatim(`${rec.file}:${rec.line} ${rec.id} (not an EPIC, TASK or IN record)`, rec.raw);
    return { ...m, unmig: { ...m.unmig, [key]: [...m.unmig[key], block] }, report: mergeReports(m.report, rep('unmigrated', `${rec.file}:${rec.line} ${rec.id}`, 'unknown record kind kept verbatim')) };
  }
  const { draft, report } = mapper(rec, m.ctx);
  return { ...m, [KEY[prefix]]: [...m[KEY[prefix]], draft], report: mergeReports(m.report, report) };
}

/** ADR files plus INDEX.md. Files without an ADR ID are moved to proma/unmigrated/. */
function routeAdrs(m, src, ctx) {
  let out = m;
  let drafts = [];
  const paths = new Map();
  for (const { name, file } of src.adrs) {
    const r = mapAdr(name, file.text, ctx);
    if (r.skip) {
      out = { ...out, relocate: [...out.relocate, { from: `decisions/${name}`, to: `unmigrated/decisions-${name}`, reason: r.skip }], report: mergeReports(out.report, rep('warnings', `decisions/${name}`, `${r.skip}; moved to proma/unmigrated/decisions-${name}`)) };
    } else {
      drafts = [...drafts, r.draft];
      paths.set(r.draft.id, { path: r.path, oldPath: r.oldPath, file });
      out = { ...out, report: mergeReports(out.report, r.report) };
    }
  }
  if (src.adrIndex) {
    const idx = applyIndex(src.adrIndex.text, drafts, ctx.lastTick);
    drafts = idx.drafts;
    out = { ...out, log: [...out.log, ...idx.log], report: mergeReports(out.report, idx.report) };
  }
  return { m: { ...out, adrs: drafts }, paths };
}

/** Dated archive files and the README index. */
function routeArchive(m, src, ctx) {
  let out = m;
  let drafts = [];
  const removed = [];
  for (const { name, file } of src.archive) {
    if (ARCHIVE_NAME_RE.test(name)) continue;
    const r = parseArchiveFile(name, file.text, ctx, firstDate(name));
    drafts = [...drafts, ...r.drafts];
    removed.push(`proma/archive/${name}`);
    out = { ...out, log: [...out.log, ...r.log], report: mergeReports(out.report, r.report) };
  }
  if (src.archiveReadme) {
    const r = parseArchiveReadme(src.archiveReadme.text, drafts, ctx);
    drafts = r.drafts;
    removed.push('proma/archive/README.md');
    out = { ...out, log: [...out.log, ...r.log], report: mergeReports(out.report, r.report) };
  }
  return { m: { ...out, archive: drafts }, removed };
}

/**
 * Parse every v1 file and fill the model. Returns { m, leads, paths, removed, ext }:
 * v1 preambles per file, ADR output paths, archive files to delete and the extension result.
 */
export function routeAll(src, ctx) {
  let m = { ...emptyModel(), ctx };
  const roadmapText = src.roadmap?.text;
  const ext = roadmapText ? mapExtensions(parseV1(roadmapText)) : { drafts: [], prose: [], unmigrated: [], report: emptyReport(), title: null };
  const leads = {};
  for (const [name, file] of [['ROADMAP.md', src.roadmap], ['BACKLOG.md', src.backlog], ['INBOX.md', src.inbox]]) {
    const r = routeFile(m, name, file?.text, name === 'ROADMAP.md' ? ext.title : null);
    m = r.m;
    leads[name] = r.lead;
  }
  m = { ...m, ext: ext.drafts, unmig: { ...m.unmig, roadmap: [...m.unmig.roadmap, ...ext.unmigrated] }, report: mergeReports(m.report, ext.report) };
  const adrs = routeAdrs(m, src, ctx);
  const arch = routeArchive(adrs.m, src, ctx);
  return { m: arch.m, leads, paths: adrs.paths, removed: arch.removed, ext };
}
