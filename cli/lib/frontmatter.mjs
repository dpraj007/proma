// STATE.md frontmatter (PROTOCOL §5): `---`, scalar `key: value` lines, `---`.
// Parsing never throws; problems come back in `errors` using §22 rule names.
// Editing is line-based so untouched lines keep their exact bytes.
import { FIELD_KEY_RE } from './spec.mjs';
import { PromaError } from './errors.mjs';
import { redactedSnippet } from './redact.mjs';

const KV_RE = /^([a-z][a-z0-9_]*): (.*\S)[ \t]*$/;
const FENCE_RE = /^---[ \t]*$/;

const err = (rule, line, message) => ({ rule, line, message });

function scanEntries(lines, from, to) {
  const entries = [];
  const errors = [];
  const firstSeen = new Map();
  for (let i = from; i < to; i += 1) {
    const raw = lines[i];
    if (raw.trim() === '') continue;
    const m = KV_RE.exec(raw);
    if (!m) {
      errors.push(err('malformed-frontmatter', i + 1, `not a scalar "key: value" line: ${redactedSnippet(raw)}`));
      continue;
    }
    entries.push({ key: m[1], value: m[2], line: i + 1 });
    if (firstSeen.has(m[1])) {
      errors.push(err('duplicate-key', i + 1, `dup key ${m[1]} (first at line ${firstSeen.get(m[1])})`));
    } else {
      firstSeen.set(m[1], i + 1);
    }
  }
  return { entries, errors };
}

/**
 * Parse the frontmatter of LF-normalized `text`.
 * @returns {{
 *   present: boolean, closed: boolean,
 *   entries: {key:string,value:string,line:number}[],   file order, duplicates kept
 *   values: Record<string,string>,                       first occurrence wins
 *   errors: {rule:string,line:number,message:string}[],
 *   startLine: number|null, endLine: number|null, bodyStartLine: number,
 *   body: string }}
 */
export function parseFrontmatter(text) {
  const lines = text.split('\n');
  if (!FENCE_RE.test(lines[0] ?? '')) {
    return build({ present: false, closed: false, entries: [], errors: [err('malformed-frontmatter', 1, 'no frontmatter')], endLine: null, bodyStartLine: 1, body: text });
  }
  const close = lines.findIndex((l, i) => i > 0 && FENCE_RE.test(l));
  if (close < 0) {
    // Unclosed: keep the scalar lines up to the first non-scalar one, report once.
    let stop = 1;
    while (stop < lines.length && (lines[stop].trim() === '' || KV_RE.test(lines[stop]))) stop += 1;
    const { entries } = scanEntries(lines, 1, stop);
    return build({ present: true, closed: false, entries, errors: [err('malformed-frontmatter', 1, 'frontmatter not closed')], endLine: null, bodyStartLine: 1, body: text });
  }
  const { entries, errors } = scanEntries(lines, 1, close);
  return build({
    present: true, closed: true, entries, errors, endLine: close + 1, bodyStartLine: close + 2,
    body: lines.slice(close + 1).join('\n'),
  });
}

function build(parts) {
  const values = {};
  for (const e of parts.entries) if (!Object.hasOwn(values, e.key)) values[e.key] = e.value;
  return { startLine: parts.present ? 1 : null, ...parts, values };
}

function checkPair(key, value) {
  if (!FIELD_KEY_RE.test(key)) throw new PromaError('E_FRONTMATTER_KEY', `invalid frontmatter key: ${key}`, { key });
  const text = String(value);
  if (text === '' || /[\r\n]/.test(text) || text !== text.trim()) {
    throw new PromaError('E_FRONTMATTER_VALUE', `frontmatter value for ${key} must be one trimmed non-empty line`, { key });
  }
  return text;
}

/**
 * Apply edits to a frontmatter block and return the new text (input untouched).
 * `changes` maps key -> new value (coerced with String) or null to remove the
 * key. Existing keys keep their position, unchanged keys keep their exact line,
 * new keys are appended before the closing fence in the order given.
 * Throws PromaError E_FRONTMATTER (absent/unclosed), E_FRONTMATTER_KEY, E_FRONTMATTER_VALUE.
 */
export function updateFrontmatter(text, changes) {
  const fm = parseFrontmatter(text);
  if (!fm.present || !fm.closed) {
    throw new PromaError('E_FRONTMATTER', 'cannot edit: frontmatter is absent or not closed', { errors: fm.errors });
  }
  const lines = text.split('\n');
  const dropLines = new Set();
  const replace = new Map();
  const appended = [];
  for (const [key, value] of Object.entries(changes)) {
    const hits = fm.entries.filter((e) => e.key === key);
    if (value === null) {
      for (const h of hits) dropLines.add(h.line - 1);
      continue;
    }
    const next = checkPair(key, value);
    if (hits.length === 0) appended.push(`${key}: ${next}`);
    else if (hits[0].value !== next) replace.set(hits[0].line - 1, `${key}: ${next}`);
  }
  const closeIdx = fm.endLine - 1;
  const out = [];
  lines.forEach((line, i) => {
    if (i === closeIdx) out.push(...appended);
    if (dropLines.has(i)) return;
    out.push(replace.has(i) ? replace.get(i) : line);
  });
  return out.join('\n');
}

/** Build a new frontmatter block from [{ key, value }] (LF, trailing newline). */
export function serializeFrontmatter(entries) {
  const body = entries.map(({ key, value }) => `${key}: ${checkPair(key, value)}`);
  return ['---', ...body, '---', ''].join('\n');
}
