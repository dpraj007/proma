// Internal: markdown record parser (PROTOCOL §2, §3). Use `records.mjs`.
import { HEADING_RE, FIELD_LINE_RE, PART_HEADING_RE } from './spec.mjs';
import { redactedSnippet } from './redact.mjs';

const FENCE_OPEN_RE = /^ {0,3}(`{3,}|~{3,})/;

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

/** True if `line` closes `fence`: 0-3 spaces, at least `len` fence characters, then only blanks. */
function closesFence(line, fence) {
  let at = 0;
  while (at < 3 && line[at] === ' ') at += 1;
  let run = 0;
  while (line[at + run] === fence.ch) run += 1;
  return run >= fence.len && /^[ \t]*$/.test(line.slice(at + run));
}

/**
 * For each line: true if it can carry structure (heading, field, part heading).
 * Lines inside fenced code blocks (``` or ~~~), inside HTML comments, and the
 * fence delimiter lines themselves are false (§2).
 * @param {string[]} lines
 * @returns {boolean[]}
 */
export function liveMask(lines) {
  const mask = new Array(lines.length).fill(false);
  let fence = null;
  let inComment = false;
  lines.forEach((line, i) => {
    if (inComment) {
      if (line.includes('-->')) inComment = false;
      return;
    }
    if (fence) {
      if (closesFence(line, fence)) fence = null;
      return;
    }
    const open = FENCE_OPEN_RE.exec(line);
    if (open) {
      fence = { ch: open[1][0] === '`' ? '`' : '~', len: open[1].length };
      return;
    }
    mask[i] = true;
    let at = line.indexOf('<!--');
    while (at >= 0) {
      const end = line.indexOf('-->', at + 4);
      if (end < 0) {
        inComment = true;
        break;
      }
      at = line.indexOf('<!--', end + 3);
    }
  });
  return mask;
}

const trimBlankEdges = (arr) => {
  let a = 0;
  let b = arr.length;
  while (a < b && arr[a].trim() === '') a += 1;
  while (b > a && arr[b - 1].trim() === '') b -= 1;
  return arr.slice(a, b);
};

function parseFieldBlock(lines, mask, from, to, errors) {
  const fields = [];
  const seen = new Set();
  let end = from - 1; // index of the last line consumed by the block
  for (let j = from; j <= to; j += 1) {
    const raw = lines[j];
    if (!mask[j] || raw.trim() === '' || !raw.startsWith('- ')) break;
    end = j;
    const m = FIELD_LINE_RE.exec(raw);
    if (!m) {
      errors.push({ rule: 'malformed-record', line: j + 1, message: `bad field line: ${redactedSnippet(raw)}` });
      continue;
    }
    fields.push({ key: m[1], value: m[2], line: j + 1 });
    if (seen.has(m[1])) errors.push({ rule: 'duplicate-key', line: j + 1, message: `dup key ${m[1]}` });
    seen.add(m[1]);
  }
  return { fields, end };
}

function parseParts(lines, mask, from, to) {
  const heads = [];
  for (let j = from; j <= to; j += 1) {
    if (mask[j] && PART_HEADING_RE.test(lines[j])) heads.push(j);
  }
  const parts = {};
  heads.forEach((h, k) => {
    const name = PART_HEADING_RE.exec(lines[h])[1].trim();
    if (Object.hasOwn(parts, name)) return;
    const stop = k + 1 < heads.length ? heads[k + 1] - 1 : to;
    const text = trimBlankEdges(lines.slice(h + 1, stop + 1)).join('\n');
    parts[name] = { text, line: h + 1 };
  });
  return parts;
}

function buildRecord(lines, mask, start, blockEnd, heading, errors) {
  let last = blockEnd;
  while (last > start && lines[last].trim() === '') last -= 1;
  const { fields, end } = parseFieldBlock(lines, mask, start + 1, last, errors);
  const bodyLines = trimBlankEdges(lines.slice(end + 1, last + 1));
  let bodyLine = null;
  for (let j = end + 1; j <= last; j += 1) {
    if (lines[j].trim() !== '') { bodyLine = j + 1; break; }
  }
  const values = {};
  for (const f of fields) if (!Object.hasOwn(values, f.key)) values[f.key] = f.value;
  return {
    id: heading[1],
    title: heading[2],
    line: start + 1,
    endLine: last + 1,
    fields,
    values,
    body: bodyLines.join('\n'),
    bodyLine,
    parts: parseParts(lines, mask, end + 1, last),
  };
}

/**
 * For each boundary, the line index where the `## ` section starting there ends:
 * the next `## ` boundary (a `### ` record does not end a section), else EOF. One reverse pass.
 */
function nextSectionStarts(lines, boundaries) {
  const ends = new Array(boundaries.length);
  let next = lines.length;
  for (let k = boundaries.length - 1; k >= 0; k -= 1) {
    ends[k] = next;
    if (!lines[boundaries[k]].startsWith('###')) next = boundaries[k];
  }
  return ends;
}

/**
 * Parse LF-normalized text into a record document (see README, records.mjs).
 * Never throws; grammar violations are collected in `errors`.
 */
export function parseRecords(text) {
  const lines = text.split('\n');
  const mask = liveMask(lines);
  const boundaries = []; // 0-based indexes of live `## ` / `### ` lines
  lines.forEach((l, i) => {
    if (mask[i] && (l.startsWith('### ') || /^## \S/.test(l))) boundaries.push(i);
  });
  const records = [];
  const sections = [];
  const errors = [];
  const sectionEnds = nextSectionStarts(lines, boundaries);
  boundaries.forEach((b, k) => {
    const next = k + 1 < boundaries.length ? boundaries[k + 1] : lines.length;
    const line = lines[b];
    if (line.startsWith('###')) {
      const m = HEADING_RE.exec(line);
      if (!m) errors.push({ rule: 'malformed-record', line: b + 1, message: `bad heading: ${redactedSnippet(line)}` });
      else records.push(buildRecord(lines, mask, b, next - 1, m, errors));
      return;
    }
    let end = sectionEnds[k] - 1;
    while (end > b && lines[end].trim() === '') end -= 1;
    sections.push({ title: line.slice(3).trim(), line: b + 1, endLine: end + 1 });
  });
  errors.sort((x, y) => x.line - y.line);
  const first = boundaries.length ? boundaries[0] : lines.length;
  return deepFreeze({
    lines,
    preamble: lines.slice(0, first).join('\n'),
    records,
    sections,
    errors,
    boundaries: boundaries.map((x) => x + 1),
  });
}
