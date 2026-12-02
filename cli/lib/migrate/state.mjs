// v1 STATE.md -> frontmatter values, flags, LOG lines and unmigrated lines
// (PROTOCOL Appendix B, "STATE").
import { liveMask } from '../records.mjs';
import { isValidDate } from '../clock.mjs';
import { parseField } from './v1.mjs';
import { datesIn, firstDate, idsIn, oneLine, rep, mergeReports, emptyReport, isHr, trimBlank, verbatim } from './util.mjs';
import { flagOf, emptyValue, pureEmpty } from './vocab.mjs';

const DROPPED_KEYS = ['state', 'last_completed', 'session_start'];
const HISTORY_RE = /^(progress log|boot log|daily summary|weekly summary|self-heal log)/i;
const FLAGS_RE = /^open flags?\b/i;
const H1_RE = /^#\s+(?:STATE\b\s*[—–:-]*\s*)?(.*)$/;
const KEPT = ['current_epic', 'current_task', 'task_started', 'last_tick', 'tick_count', 'project'];

/** Split STATE text into { lead, sections: [{ title, lines }] } on live `## ` headings. */
export function splitSections(text) {
  const lines = text.split('\n');
  const mask = liveMask(lines);
  const sections = [];
  const lead = [];
  lines.forEach((l, i) => {
    if (mask[i] && /^## \S/.test(l)) sections.push({ title: l.slice(3).trim(), lines: [] });
    else (sections.length ? sections[sections.length - 1].lines : lead).push(l);
  });
  return { lead, sections };
}

/** Project name from the H1 of STATE.md, or `fallback`. */
function projectName(lead, fallback) {
  const h1 = lead.find((l) => /^# \S/.test(l));
  const name = h1 ? oneLine(H1_RE.exec(h1)?.[1] ?? '') : '';
  return name === '' ? fallback : name;
}

/** Bold fields of the lead: { fields: [{key,value,raw}], rest: nonblank non-field lines }. */
function leadFields(lead) {
  const fields = [];
  const rest = [];
  let titleSeen = false;
  for (const l of lead) {
    const f = parseField(l);
    const title = !titleSeen && /^# \S/.test(l);
    titleSeen = titleSeen || title;
    if (f) fields.push({ ...f, raw: l });
    else if (l.trim() !== '' && !title && !isHr(l)) rest.push(l);
  }
  return { fields, rest };
}

const lastOf = (fields, key) => fields.filter((f) => f.key === key).at(-1);

/** `EPIC-02 — Title` -> `EPIC-02`; empty or `(none)` -> `none`. */
function pointer(value, prefix) {
  if (emptyValue(value).empty) return 'none';
  return idsIn(value).find((id) => id.startsWith(`${prefix}-`)) ?? 'none';
}

function intOf(value) {
  const m = /\d+/.exec(value ?? '');
  return m ? m[0] : '0';
}

/** Dates found in history sections, used when STATE lacks a valid last_tick. */
function historyDates(sections) {
  return sections.filter((s) => HISTORY_RE.test(s.title)).flatMap((s) => s.lines.flatMap(datesIn));
}

/** Frontmatter meta (strings) from the STATE bold fields. */
function metaOf(fields, sections, today) {
  const tick = firstDate(lastOf(fields, 'last_tick')?.value);
  const newest = historyDates(sections).sort().at(-1);
  return {
    current_epic: pointer(lastOf(fields, 'current_epic')?.value, 'EPIC'),
    current_task: pointer(lastOf(fields, 'current_task')?.value, 'TASK'),
    task_started: firstDate(lastOf(fields, 'task_started')?.value) ?? 'none',
    last_tick: tick ?? newest ?? today,
    tick_count: intOf(lastOf(fields, 'tick_count')?.value),
  };
}

/** LOG lines (date, text) and unmigrated lines for the STATE bold fields. */
function fieldOutputs(fields, meta) {
  const log = [];
  const unmigrated = [];
  const date = meta.last_tick;
  const seen = new Map();
  for (const f of fields) seen.set(f.key, [...(seen.get(f.key) ?? []), f]);
  for (const [key, list] of seen) {
    if (DROPPED_KEYS.includes(key)) {
      list.forEach((f) => log.push({ date, text: `STATE ${key}: ${f.value}` }));
    } else if (KEPT.includes(key)) {
      list.slice(0, -1).forEach((f) => log.push({ date, text: `STATE duplicate key ${key} (earlier value): ${f.value}` }));
      const f = list.at(-1);
      const changed = meta[key] !== undefined && !pureEmpty(f.value) && oneLine(f.value) !== meta[key];
      if (changed) log.push({ date, text: `STATE ${key}: ${f.value}` });
    } else {
      list.forEach((f) => unmigrated.push(f.raw));
    }
  }
  return { log, unmigrated };
}

const FLAG_START_RE = /^((?:EPIC|TASK|IN|ADR)-\d+)(?![A-Za-z0-9-])(?:\*\*|__)?[\s—–:-]*(.*)$/;

/** One flag bullet: { flag } for an active flag, { struck } for a resolved one, or null (not a flag line). */
function flagLine(line, color) {
  const body = line.replace(/^[\s>*+~_\u{1F534}\u{1F7E1}️-]+/u, '').trim();
  const m = FLAG_START_RE.exec(body);
  if (!m) return null;
  if (/~~/.test(line)) return { struck: line };
  return { flag: { color: flagOf(line) ?? color, id: m[1], reason: oneLine(m[2]) || 'flagged in v1' } };
}

/** `## Open Flags` lines -> { flags, struck, stray } (stray = lines that do not start with an ID). */
export function parseFlags(lines) {
  const out = { flags: [], struck: [], stray: [] };
  let color = 'yellow';
  for (const l of lines) {
    const head = /^###\s+(red|yellow)\b/i.exec(l);
    if (head) {
      color = head[1].toLowerCase();
    } else if (!(/^###\s/.test(l) || l.trim() === '' || /^[-*]\s*\(?\s*none\s*\)?\s*$/i.test(l) || isHr(l))) {
      const f = flagLine(l, color);
      if (f?.flag) out.flags.push(f.flag);
      else if (f?.struck) out.struck.push(f.struck);
      else out.stray.push(l);
    }
  }
  return out;
}

const stripMarker = (l) => l.replace(/^\s*(?:[-*+]|\d+\.)\s+/, '').replace(/^#+\s+/, '').trim();
const DATED_RE = /^(\d{4}-\d{2}-\d{2})(?:\s*[:\-—–]\s*|\s+)(.*)$/;

/** One history section -> LOG lines [{ date, text }]. */
export function historyLines(title, lines, fallbackDate) {
  const label = /^progress log/i.test(title) ? '' : `${oneLine(title)}: `;
  let ctxDate = null;
  const out = [];
  for (const raw of lines) {
    const text = stripMarker(raw);
    if (text === '' || isHr(raw)) continue;
    const lead = DATED_RE.exec(text);
    if (lead && isValidDate(lead[1]) && lead[2] !== '') {
      out.push({ date: lead[1], text: `${label}${oneLine(lead[2])}` });
      continue;
    }
    const own = datesIn(text).at(-1);
    if (own && !/^\s*[-*+]\s/.test(raw)) ctxDate = own;
    out.push({ date: ctxDate ?? fallbackDate, text: `${label}${oneLine(text)}` });
  }
  return out;
}

/** Sort LOG entries by date (stable). */
export const sortLog = (entries) => [...entries].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

function flagsSection(s, body, meta) {
  const parsed = parseFlags(body);
  const unmigrated = parsed.stray.length ? [verbatim(`STATE.md ## ${s.title} (lines that do not start with an ID)`, parsed.stray)] : [];
  const log = parsed.struck.map((l) => ({ date: meta.last_tick, text: `${oneLine(s.title)}: ${oneLine(stripMarker(l))}` }));
  const note = `${parsed.flags.length} flag line(s) -> ## Flags, ${log.length} struck-through line(s) -> LOG.md`;
  return { flags: parsed.flags, log, unmigrated, report: rep('dropped', `STATE.md ## ${s.title}`, note) };
}

function historySection(s, body, meta) {
  const entries = historyLines(s.title, body, meta.last_tick);
  return { flags: [], log: entries, unmigrated: [], report: rep('dropped', `STATE.md ## ${s.title}`, `${entries.length} line(s) -> LOG.md`) };
}

function otherSection(s, body) {
  if (body.length === 0) return { flags: [], log: [], unmigrated: [], report: emptyReport() };
  const report = rep('unmigrated', `STATE.md ## ${s.title}`, `${body.length} line(s) kept verbatim under ## Unmigrated`);
  return { flags: [], log: [], unmigrated: [verbatim(`STATE.md ## ${s.title}`, body)], report };
}

function sectionOutputs(sections, meta) {
  const parts = sections.map((s) => {
    const body = trimBlank(s.lines);
    if (FLAGS_RE.test(s.title)) return flagsSection(s, body, meta);
    if (HISTORY_RE.test(s.title)) return historySection(s, body, meta);
    return otherSection(s, body);
  });
  return {
    flags: parts.flatMap((p) => p.flags),
    log: parts.flatMap((p) => p.log),
    unmigrated: parts.flatMap((p) => p.unmigrated),
    report: mergeReports(...parts.map((p) => p.report)),
  };
}

/**
 * Map a v1 STATE.md (LF text). Returns { project, meta, flags, log, unmigrated, report }
 * where `meta` holds the frontmatter values, `log` is [{ date, text }] and
 * `unmigrated` is an array of line blocks.
 */
export function mapState(text, { today, fallbackProject }) {
  const { lead, sections } = splitSections(text);
  const { fields, rest } = leadFields(lead);
  const meta = metaOf(fields, sections, today);
  const fo = fieldOutputs(fields, meta);
  const so = sectionOutputs(sections, meta);
  const loose = rest.length > 0 ? [verbatim('STATE.md (text outside any section)', rest)] : [];
  const unknown = fo.unmigrated.length > 0 ? [verbatim('STATE.md (unknown fields)', fo.unmigrated)] : [];
  const named = lastOf(fields, 'project')?.value;
  const report = mergeReports(so.report,
    ...fo.log.map((e) => rep('dropped', 'STATE.md field', `${e.text} -> LOG.md`)),
    ...fo.unmigrated.map((l) => rep('unmigrated', 'STATE.md field', l)));
  return {
    project: named ? oneLine(named) : projectName(lead, fallbackProject),
    meta,
    flags: so.flags,
    log: [...fo.log, ...so.log],
    history: so.log,
    unmigrated: [...unknown, ...loose, ...so.unmigrated],
    report,
  };
}
