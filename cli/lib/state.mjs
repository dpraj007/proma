// STATE.md (PROTOCOL §5): frontmatter + `## Flags` + `## Handoff`.
import { FLAG_LINE_RE, FLAGS_NONE_LINE, FIELD_LINE_RE, HANDOFF_FIELD_NAMES, compareIds } from './spec.mjs';
import { parseFrontmatter } from './frontmatter.mjs';
import { liveMask } from './records-parse.mjs';
import { redactedSnippet } from './redact.mjs';

// Linear: capture the rest of the line and trim it (a lazy group before `\s*$` is quadratic).
const SECTION_RE = /^## (\S[^\n]*)$/;

/** Live `## ` headings of `lines`: [{ title, index }] (index is 0-based). */
function findSections(lines) {
  const mask = liveMask(lines);
  const out = [];
  lines.forEach((l, i) => {
    const m = mask[i] ? SECTION_RE.exec(l) : null;
    if (m) out.push({ title: m[1].trim(), index: i });
  });
  return out;
}

function sectionRange(lines, sections, title) {
  const k = sections.findIndex((s) => s.title === title);
  if (k < 0) return null;
  const from = sections[k].index + 1;
  const to = k + 1 < sections.length ? sections[k + 1].index : lines.length;
  return { heading: sections[k].index, from, to };
}

function parseFlags(lines, range, offset) {
  const entries = [];
  const errors = [];
  let none = false;
  for (let i = range.from; i < range.to; i += 1) {
    const raw = lines[i];
    if (raw.trim() === '') continue;
    const m = FLAG_LINE_RE.exec(raw);
    if (m) entries.push({ color: m[1], id: m[2], reason: m[3], line: offset + i });
    else if (raw.trimEnd() === FLAGS_NONE_LINE) none = true;
    else errors.push({ line: offset + i, message: `bad flag line: ${redactedSnippet(raw)}` });
  }
  return { present: true, line: offset + range.heading, entries, none, errors };
}

function parseHandoff(lines, range, offset) {
  const fields = [];
  const errors = [];
  const values = {};
  for (let i = range.from; i < range.to; i += 1) {
    const raw = lines[i];
    if (raw.trim() === '') continue;
    const m = FIELD_LINE_RE.exec(raw);
    if (!m) {
      errors.push({ rule: 'bad-handoff', line: offset + i, message: `bad handoff line: ${redactedSnippet(raw)}` });
      continue;
    }
    fields.push({ key: m[1], value: m[2], line: offset + i });
    if (Object.hasOwn(values, m[1])) {
      errors.push({ rule: 'duplicate-key', line: offset + i, message: `dup key ${m[1]}` });
    } else {
      values[m[1]] = m[2];
    }
  }
  return { present: true, line: offset + range.heading, fields, values, errors };
}

const ABSENT_FLAGS = { present: false, line: null, entries: [], none: false, errors: [] };
const ABSENT_HANDOFF = { present: false, line: null, fields: [], values: {}, errors: [] };

/**
 * Parse STATE.md text (LF-normalized). Never throws.
 * @returns {{ frontmatter, body, bodyStartLine, sections:{title,line}[],
 *   flags:{present,line,entries:{color,id,reason,line}[],none,errors},
 *   handoff:{present,line,fields:{key,value,line}[],values,errors} }}
 * flags.errors entries have no §22 rule; handoff.errors carry rule
 * 'bad-handoff' or 'duplicate-key'. Line numbers are absolute file lines.
 */
export function parseState(text) {
  const frontmatter = parseFrontmatter(text);
  const body = frontmatter.body;
  const offset = frontmatter.bodyStartLine; // file line of body line index 0
  const lines = body.split('\n');
  const sections = findSections(lines);
  const flagsRange = sectionRange(lines, sections, 'Flags');
  const handoffRange = sectionRange(lines, sections, 'Handoff');
  return {
    frontmatter,
    body,
    bodyStartLine: offset,
    sections: sections.map((s) => ({ title: s.title, line: offset + s.index })),
    flags: flagsRange ? parseFlags(lines, flagsRange, offset) : ABSENT_FLAGS,
    handoff: handoffRange ? parseHandoff(lines, handoffRange, offset) : ABSENT_HANDOFF,
  };
}

/**
 * Replace the content of `## <title>` with `contentLines`, keeping the heading
 * and the blank lines that followed the old content. A missing section is
 * appended at the end. Returns new text.
 */
export function replaceSection(text, title, contentLines) {
  const lines = text.split('\n');
  const range = sectionRange(lines, findSections(lines), title);
  if (!range) {
    const base = text.endsWith('\n') ? text : `${text}\n`;
    return `${base}\n## ${title}\n${contentLines.join('\n')}\n`;
  }
  let keep = range.to;
  while (keep > range.from && lines[keep - 1].trim() === '') keep -= 1;
  return [...lines.slice(0, range.from), ...contentLines, ...lines.slice(keep)].join('\n');
}

const FLAG_RANK = { red: 0, yellow: 1 };

/** Order flags as §5 requires: red first, then yellow, then by ID. */
export function sortFlags(flags) {
  return [...flags].sort((a, b) => FLAG_RANK[a.color] - FLAG_RANK[b.color] || compareIds(a.id, b.id));
}

/**
 * Rewrite `## Flags` from [{ color: 'red'|'yellow', id, reason }] (any order;
 * sorted per §5). An empty list writes `- none`. Returns new text.
 */
export function setFlags(text, flags) {
  const lines = flags.length
    ? sortFlags(flags).map((f) => `- ${f.color}: ${f.id} — ${f.reason}`)
    : [FLAGS_NONE_LINE];
  return replaceSection(text, 'Flags', lines);
}

/**
 * Rewrite `## Handoff`: existing values merged with `changes`, canonical
 * fields first (agent, task, state, next, uncommitted), unknown fields after.
 * Returns new text.
 */
export function setHandoff(text, changes) {
  const current = parseState(text).handoff.values;
  const merged = { ...current, ...changes };
  const extra = Object.keys(merged).filter((k) => !HANDOFF_FIELD_NAMES.includes(k));
  const keys = [...HANDOFF_FIELD_NAMES.filter((k) => Object.hasOwn(merged, k)), ...extra];
  return replaceSection(text, 'Handoff', keys.map((k) => `- ${k}: ${merged[k]}`));
}
