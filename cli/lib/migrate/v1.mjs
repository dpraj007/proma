// Parser for protocol 1.x markdown: `##` status sections, `### ID — title`
// records with `- **key:** value` fields, and plain tables. Never throws.
import { liveMask } from '../records.mjs';
import { trimBlank, trimTrailingRules } from './util.mjs';

const RECORD_RE = /^### ([A-Z]{2,6}(?:-[A-Za-z0-9-]+)?)(?:[ \t]+[—–-]+[ \t]+(.*?))?[ \t]*$/;
const SECTION_RE = /^## (\S.*?)\s*$/;
const FIELD_RE = /^[-*] \*\*([^*]+?)\*\*[ \t]*(.*)$/;
const INDENT_RE = /^[ \t]+\S/;

/** `Date opened` -> `date_opened`. */
export const keyOf = (raw) => raw.trim().replace(/:$/, '').toLowerCase().replace(/[\s-]+/g, '_').replace(/[^a-z0-9_]/g, '');

/** One v1 field line, or null. `**key:** v` and `**key**: v` both match. */
export function parseField(line) {
  const m = FIELD_RE.exec(line);
  if (!m) return null;
  const colonInside = m[1].trim().endsWith(':');
  const colonAfter = m[2].startsWith(':');
  if (!colonInside && !colonAfter) return null;
  const value = colonAfter ? m[2].slice(1).trim() : m[2].trim();
  return { key: keyOf(m[1]), rawKey: m[1].trim().replace(/:$/, ''), value };
}

/** Consume the field block at the head of `rest`; returns { fields, body }. */
export function takeFields(rest, offset) {
  const fields = [];
  let i = 0;
  while (i < rest.length && rest[i].trim() === '' && fields.length === 0) i += 1;
  for (; i < rest.length; i += 1) {
    const f = parseField(rest[i]);
    if (f) {
      fields.push({ ...f, subs: [], line: offset + i + 1, raw: rest[i] });
    } else if (fields.length > 0 && INDENT_RE.test(rest[i])) {
      const last = fields[fields.length - 1];
      fields[fields.length - 1] = { ...last, subs: [...last.subs, rest[i]] };
    } else {
      break;
    }
  }
  return { fields, body: trimTrailingRules(trimBlank(rest.slice(i))) };
}

function buildRecord(match, rawLines, line, section) {
  const { fields, body } = takeFields(rawLines.slice(1), line);
  return {
    id: match[1], title: (match[2] ?? '').trim(), line, section, fields, body,
    raw: trimTrailingRules(rawLines),
  };
}

/**
 * Parse LF text into { lead, sections }. `lead` is everything before the first
 * `##`/`###` heading (H1, prose). Each section is { title, line, text, records }
 * where `text` holds the non-record lines directly under the heading (and any
 * unrecognised `###` blocks). Records before the first `##` sit in a section
 * with `title: null`.
 */
export function parseV1(text) {
  const lines = text.split('\n');
  const mask = liveMask(lines);
  const lead = [];
  const sections = [{ title: null, line: 0, text: [], records: [] }];
  let cur = null; // { match, lines, line }
  let sink = lead; // where non-record lines currently go

  const flush = () => {
    if (!cur) return;
    const sec = sections[sections.length - 1];
    sec.records.push(buildRecord(cur.match, cur.lines, cur.line, sec.title));
    cur = null;
  };
  lines.forEach((l, i) => {
    const sec = mask[i] ? SECTION_RE.exec(l) : null;
    const rec = mask[i] && !sec && l.startsWith('### ') ? RECORD_RE.exec(l) : null;
    if (sec) {
      flush();
      sections.push({ title: sec[1], line: i + 1, text: [], records: [] });
      sink = sections[sections.length - 1].text;
    } else if (rec) {
      flush();
      cur = { match: rec, lines: [l], line: i + 1 };
    } else if (mask[i] && l.startsWith('### ')) {
      flush();
      sink = sections[sections.length - 1].text;
      sink.push(l);
    } else if (cur) {
      cur.lines.push(l);
    } else {
      sink.push(l);
    }
  });
  flush();
  return { lead: trimTrailingRules(lead), sections: sections.map((s) => ({ ...s, text: trimBlank(s.text) })) };
}

/** Every record of a parsed file, in file order. */
export const recordsOf = (parsed) => parsed.sections.flatMap((s) => s.records);

/** Markdown tables in `lines` (a header row followed by a separator row): [{ header, rows, line }], cells trimmed. */
export function parseTables(lines) {
  const tables = [];
  let cur = null;
  const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
  lines.forEach((l, i) => {
    if (!l.trim().startsWith('|')) {
      cur = null;
      return;
    }
    const row = cells(l);
    if (!cur) {
      cur = { header: row.map((c) => c.toLowerCase()), rows: [], line: i + 1, sepSeen: false };
      tables.push(cur);
    } else if (!cur.sepSeen && cur.rows.length === 0 && row.every((c) => /^:?-+:?$/.test(c))) {
      cur.sepSeen = true;
    } else {
      cur.rows.push({ cells: row, line: i + 1 });
    }
  });
  return tables.filter((t) => t.sepSeen);
}

/** 1-based numbers of the lines that belong to the tables of `lines` (header, separator and rows). */
export function tableLineNumbers(lines) {
  return new Set(parseTables(lines).flatMap((t) => [t.line, t.line + 1, ...t.rows.map((r) => r.line)]));
}
