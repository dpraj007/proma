// Internal: pure edit helpers for record documents. Use `records.mjs`.
// Every helper splices the document's lines and re-parses, so the result is a
// new, consistent, frozen doc and the input is never touched. Lines of records
// that were not edited keep their exact bytes (§3).
import { FIELD_KEY_RE } from './spec.mjs';
import { PromaError } from './errors.mjs';
import { parseRecords } from './records-parse.mjs';

const fromLines = (lines) => parseRecords(lines.join('\n'));

/** Drop trailing newlines with a reverse index scan (a /\n+$/ regex is quadratic on a long run). */
function trimTrailingNewlines(text) {
  let end = text.length;
  while (end > 0 && text[end - 1] === '\n') end -= 1;
  return text.slice(0, end);
}

/**
 * Resolve an id string or a record object to a record of `doc`.
 * Throws E_NO_RECORD (absent) or E_DUPLICATE_ID (several records share the id;
 * pass the record object to pick one).
 */
export function locate(doc, ref) {
  if (ref && typeof ref === 'object') {
    const hit = doc.records.find((r) => r.line === ref.line && r.id === ref.id);
    if (!hit) throw new PromaError('E_NO_RECORD', `record ${ref.id} (line ${ref.line}) not in document`, { id: ref.id });
    return hit;
  }
  const hits = doc.records.filter((r) => r.id === ref);
  if (hits.length === 0) throw new PromaError('E_NO_RECORD', `no record ${ref} in document`, { id: ref });
  if (hits.length > 1) {
    throw new PromaError('E_DUPLICATE_ID', `${ref} occurs ${hits.length} times; pass a record object`, { id: ref });
  }
  return hits[0];
}

function checkKeyValue(key, value) {
  if (!FIELD_KEY_RE.test(key)) throw new PromaError('E_FIELD_KEY', `invalid field key: ${key}`, { key });
  const text = String(value);
  if (text === '' || /[\r\n]/.test(text) || text !== text.trim()) {
    throw new PromaError('E_FIELD_VALUE', `value for ${key} must be one trimmed non-empty line`, { key });
  }
  return text;
}

/**
 * Set field `key` to `value`. An existing field (first occurrence) is replaced
 * in place; a new field is added at the end of the field block.
 * Returns the same doc object when nothing changes.
 */
export function setField(doc, ref, key, value) {
  const rec = locate(doc, ref);
  const text = checkKeyValue(key, value);
  const lines = [...doc.lines];
  const existing = rec.fields.find((f) => f.key === key);
  if (existing) {
    if (existing.value === text) return doc;
    lines[existing.line - 1] = `- ${key}: ${text}`;
    return fromLines(lines);
  }
  const after = rec.fields.length ? rec.fields[rec.fields.length - 1].line : rec.line;
  const insert = [`- ${key}: ${text}`];
  const next = lines[after];
  if (rec.fields.length === 0 && next !== undefined && next.trim() !== '') insert.push('');
  lines.splice(after, 0, ...insert);
  return fromLines(lines);
}

/** Remove every occurrence of field `key`; returns the same doc if absent. */
export function removeField(doc, ref, key) {
  const rec = locate(doc, ref);
  const drop = new Set(rec.fields.filter((f) => f.key === key).map((f) => f.line - 1));
  if (drop.size === 0) return doc;
  return fromLines(doc.lines.filter((_, i) => !drop.has(i)));
}

/**
 * Append a record after the last record (before any trailing `##` section).
 * `recordText` must hold exactly one well-formed record. Throws E_BAD_RECORD
 * or E_DUPLICATE_ID (the id already exists in `doc`).
 */
export function appendRecord(doc, recordText) {
  const rec = trimTrailingNewlines(recordText.replace(/\r\n/g, '\n')).split('\n');
  const parsed = parseRecords(rec.join('\n'));
  if (parsed.records.length !== 1 || parsed.errors.length > 0 || parsed.records[0].line !== 1) {
    throw new PromaError('E_BAD_RECORD', 'appendRecord needs exactly one well-formed record starting with its heading', {
      errors: parsed.errors,
    });
  }
  const id = parsed.records[0].id;
  if (doc.records.some((r) => r.id === id)) {
    throw new PromaError('E_DUPLICATE_ID', `${id} already exists in document`, { id });
  }
  const lines = [...doc.lines];
  if (doc.records.length > 0) {
    const at = doc.records[doc.records.length - 1].endLine;
    lines.splice(at, 0, '', ...rec);
    return fromLines(lines);
  }
  while (lines.length && lines[lines.length - 1].trim() === '') lines.pop();
  return fromLines([...lines, ...(lines.length ? [''] : []), ...rec, '']);
}

/** Remove a record with its trailing blank lines; returns a new doc. */
export function removeRecord(doc, ref) {
  const rec = locate(doc, ref);
  const start = rec.line - 1;
  const nextBoundary = doc.boundaries.find((b) => b > rec.line);
  const end = nextBoundary ? nextBoundary - 1 : doc.lines.length;
  const kept = [...doc.lines.slice(0, start), ...doc.lines.slice(end)];
  if (!nextBoundary) {
    while (kept.length && kept[kept.length - 1].trim() === '') kept.pop();
    if (kept.length) kept.push('');
  }
  return fromLines(kept);
}

/** Verbatim text of a record (heading through last content line), no trailing newline. */
export function recordText(doc, ref) {
  const rec = locate(doc, ref);
  return doc.lines.slice(rec.line - 1, rec.endLine).join('\n');
}
