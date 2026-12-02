// v1 ADR files and decisions/INDEX.md -> v2 ADR drafts (PROTOCOL Appendix B, "ADR").
import { liveMask } from '../records.mjs';
import { parseAdrFilename, adrFilename } from '../spec.mjs';
import { makeDraft, withField, withNote, withFree, withPart, field } from './draft.mjs';
import { pick, leftovers, dateOf, idList, joinIds, pickedSubs } from './fields.mjs';
import { takeFields, parseTables, tableLineNumbers } from './v1.mjs';
import { statusOf, isBare } from './vocab.mjs';
import { oneLine, idsIn, rep, mergeReports, emptyReport, trimBlank, unique, squash } from './util.mjs';

const SPEC = {
  status: ['status'],
  opened: ['date', 'created', 'opened', 'date_opened'],
  affects: ['affects', 'related', 'informs'],
  superseded: ['superseded_by'],
};
const CANON = ['Context', 'Options', 'Decision', 'Rationale', 'Consequences', 'Alternatives Considered'];
const REQUIRED = ['Context', 'Decision', 'Consequences'];
const H1_RE = /^#\s+(ADR-\d+)\s*[—–:-]*\s*(.*)$/;

/** Demote headings inside an ADR section so they cannot start a record. */
function demote(lines) {
  const mask = liveMask(lines);
  return lines.map((l, i) => (mask[i] && /^###\s/.test(l) ? `##${l}` : l));
}

/** Split lines after the field block into { free, sections: [{ name, lines }] } on live `## `. */
function splitParts(lines) {
  const mask = liveMask(lines);
  const free = [];
  const sections = [];
  lines.forEach((l, i) => {
    const m = mask[i] ? /^##\s+(\S.*?)\s*$/.exec(l) : null;
    if (m) sections.push({ name: CANON.find((c) => c.toLowerCase() === m[1].toLowerCase()) ?? m[1], lines: [] });
    else if (sections.length) sections[sections.length - 1].lines.push(l);
    else free.push(l);
  });
  return { free, sections };
}

function statusPart(f) {
  const text = oneLine(f?.value ?? '');
  const mapped = statusOf('adr', text);
  const by = idsIn(text).find((i) => i.startsWith('ADR-')) ?? null;
  const superseded = mapped === 'superseded' && by === null;
  const status = superseded ? 'accepted' : (mapped ?? 'proposed');
  const note = text === '' ? 'status not set in v1' : isBare(text, status) ? null : `v1 status: ${text}`;
  const warn = text !== '' && mapped === null ? `unrecognised status "${text}", set to proposed` : superseded ? `status "${text}" names no successor ADR, set to accepted` : null;
  return { status, by: mapped === 'superseded' ? by : null, note, warn };
}

/**
 * Map one v1 ADR file (LF text). Returns { draft, path, report } or
 * { skip: reason } when no ADR ID can be found in the heading or file name.
 */
export function mapAdr(name, text, ctx) {
  const lines = text.split('\n');
  const h1i = lines.findIndex((l) => /^# \S/.test(l));
  const h1 = h1i >= 0 ? H1_RE.exec(lines[h1i]) : null;
  const named = parseAdrFilename(name);
  const id = h1?.[1] ?? named?.id;
  if (!id) return { skip: `no ADR id in the heading or the file name of ${name}` };
  const title = oneLine(h1?.[2] ?? '') || named?.slug.replace(/-/g, ' ') || id;
  const after = h1i >= 0 ? lines.slice(h1i + 1) : lines;
  const { fields, body } = takeFields(after, 0);
  const { got, rest } = pick(fields, SPEC);
  const st = statusPart(got.status);
  const opened = dateOf('opened', got.opened);
  const aff = got.affects ? idList(got.affects.value, ['EPIC', 'TASK', 'IN', 'ADR']) : { ids: [], residue: '' };
  const left = leftovers(rest);
  const { free, sections } = splitParts(body);
  let d = makeDraft('adr', id, title, { file: `decisions/${name}`, line: 1 });
  d = withField(d, 'status', st.status);
  d = withField(d, 'opened', opened.date ?? ctx.firstMention(id) ?? ctx.lastTick);
  d = withField(d, 'affects', joinIds(aff.ids));
  if (st.by) d = withField(d, 'superseded_by', st.by);
  const affNote = got.affects && aff.residue !== '' ? `v1 affects: ${oneLine(got.affects.value)}` : null;
  const openedNote = got.opened && !opened.date ? `v1 date: ${oneLine(got.opened.value)}` : opened.note;
  d = [st.note, openedNote, affNote, ...left.notes].filter(Boolean).reduce(withNote, d);
  const extra = [...pickedSubs(got), ...left.free];
  d = withFree(d, [...trimBlank(free), ...(extra.length ? ['', ...extra] : [])]);
  d = sections.reduce((acc, s) => withPart(acc, s.name, demote(trimBlank(s.lines))), d);
  d = REQUIRED.reduce((acc, p) => (acc.parts.some((x) => x.name === p) ? acc : withPart(acc, p, ['<!-- not recorded in v1 -->'])), d);
  const path = named?.id === id ? `proma/decisions/${name}` : `proma/decisions/${adrFilename(id, title)}`;
  const where = `decisions/${name}`;
  const report = mergeReports(rep('mapped', where, `${id}: status -> ${st.status}`), st.warn ? rep('warnings', where, st.warn) : emptyReport());
  return { draft: { ...d, meta: {} }, path, oldPath: `proma/decisions/${name}`, report };
}

const cellOf = (row, header, names) => {
  const i = header.findIndex((h) => names.includes(h));
  return i >= 0 ? (row.cells[i] ?? '') : '';
};

function draftText(d) {
  return squash([d.title, ...d.fields.map(([, v]) => v), ...d.notes, ...d.free, ...d.parts.flatMap((p) => p.lines)].join(' '));
}

/** Fold one INDEX row into its ADR draft; returns the new draft. */
function applyRow(d, header, row) {
  const related = cellOf(row, header, ['related', 'affects']);
  const ids = idList(related, ['EPIC', 'TASK', 'IN', 'ADR']);
  const known = (field(d, 'affects') ?? 'none').split(',').map((s) => s.trim()).filter((s) => s && s !== 'none');
  let out = withField(d, 'affects', joinIds(unique([...known, ...ids.ids])));
  if (related !== '' && ids.residue !== '') out = withNote(out, `INDEX related: ${related}`);
  const text = draftText(out);
  header.forEach((h, i) => {
    const cell = squash(row.cells[i] ?? '');
    if (['id', 'related', 'affects'].includes(h) || cell === '' || text.includes(cell)) return;
    out = withNote(out, `INDEX ${h}: ${cell}`);
  });
  return out;
}

/**
 * Fold decisions/INDEX.md into the ADR drafts. Returns { drafts, log, report }:
 * `log` are [{ date, text }] for rows and lines that have no ADR to attach to.
 */
export function applyIndex(text, drafts, lastTick) {
  const lines = text.split('\n');
  const tables = parseTables(lines);
  const rowLines = tableLineNumbers(lines);
  let out = drafts;
  const log = [];
  for (const t of tables) {
    const idCol = t.header.indexOf('id');
    for (const row of t.rows) {
      const id = idCol >= 0 ? row.cells[idCol] : '';
      const target = out.find((d) => d.id === id);
      if (target) out = out.map((d) => (d === target ? applyRow(d, t.header, row) : d));
      else log.push({ date: lastTick, text: `decisions/INDEX.md row: ${row.cells.join(' | ')}` });
    }
  }
  lines.forEach((l, i) => {
    if (l.trim() !== '' && !rowLines.has(i + 1)) log.push({ date: lastTick, text: `decisions/INDEX.md: ${oneLine(l.replace(/^#+\s*/, ''))}` });
  });
  const report = rep('dropped', 'decisions/INDEX.md', `dropped; ${tables.reduce((n, t) => n + t.rows.length, 0)} row(s) folded into the ADR files, ${log.length} line(s) -> LOG.md`);
  return { drafts: out, log, report };
}
