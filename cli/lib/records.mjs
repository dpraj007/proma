// Record documents: ROADMAP, BACKLOG, INBOX, ADR, archive and registered files
// (PROTOCOL §3). Public facade over records-parse.mjs and records-edit.mjs.
import { ANSWER_PLACEHOLDER } from './spec.mjs';
import { parseRecords } from './records-parse.mjs';

export { parseRecords, liveMask } from './records-parse.mjs';
export { setField, removeField, appendRecord, removeRecord, recordText, locate } from './records-edit.mjs';

/** Byte-exact inverse of parseRecords for an unmodified doc; edited docs differ only on touched lines. */
export function serialize(doc) {
  return doc.lines.join('\n');
}

/** Value of field `key` (first occurrence) or undefined. */
export function getField(record, key) {
  return Object.hasOwn(record.values, key) ? record.values[key] : undefined;
}

/** First record with this id, or undefined. */
export function findRecord(doc, id) {
  return doc.records.find((r) => r.id === id);
}

/**
 * Text of the `#### Answer` part that counts as an answer (§10): everything
 * after the placeholder line (or the whole part if the placeholder was
 * deleted) with HTML comments and surrounding whitespace removed.
 */
export function answerText(record) {
  const part = record.parts.Answer;
  if (!part) return '';
  const lines = part.text.split('\n');
  const at = lines.findIndex((l) => l.trim() === ANSWER_PLACEHOLDER);
  const rest = at >= 0 ? lines.slice(at + 1) : lines;
  return stripComments(rest.join('\n')).trim();
}

/** Remove every closed `<!-- ... -->` comment in one pass (a regex with a lazy body is quadratic on unclosed markers). */
function stripComments(text) {
  const pieces = [];
  let at = 0;
  for (;;) {
    const open = text.indexOf('<!--', at);
    const close = open < 0 ? -1 : text.indexOf('-->', open + 4);
    if (close < 0) break;
    pieces.push(text.slice(at, open));
    at = close + 3;
  }
  pieces.push(text.slice(at));
  return pieces.join('');
}

/** True if the IN record has an answer (§10). */
export function hasAnswer(record) {
  return answerText(record).length > 0;
}

/** Count exit-criteria checkboxes of an epic: { checked, total }. */
export function criteria(record) {
  const part = record.parts['Exit criteria'];
  const boxes = part ? part.text.split('\n').filter((l) => /^- \[[ xX]\]/.test(l)) : [];
  return { checked: boxes.filter((l) => /^- \[[xX]\]/.test(l)).length, total: boxes.length };
}

/** An empty document (no lines). */
export function emptyDoc() {
  return parseRecords('');
}
