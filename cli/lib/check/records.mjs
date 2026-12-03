// Per-record rules driven by the §4 field tables: required fields, enums,
// dates, body parts, closed/blocked consistency, answers, archive terminality.
import { FIELDS, ENUMS, BODY_PARTS, TYPE_INFO, isTerminal } from '../spec.mjs';
import { isValidDate } from '../clock.mjs';
import { hasAnswer } from '../records.mjs';
import { finding } from './finding.mjs';
import { fieldLine } from './context.mjs';

// Conditional fields owned by another rule: closed -> closed-mismatch,
// epic signoff -> epic-signoff-missing.
const OWNED_ELSEWHERE = new Set(['task.closed', 'epic.closed', 'in.closed', 'epic.signoff']);

const statusOf = (e) => e.record.values.status;
const validStatus = (e) => ENUMS[TYPE_INFO[e.type].statusEnum].includes(statusOf(e));

function checkValue(entry, key, spec) {
  const { record, file } = entry;
  const value = record.values[key];
  const line = fieldLine(record, key);
  if (spec.kind === 'enum' && !ENUMS[spec.enum].includes(value)) {
    return [finding('bad-enum', file, line, `${key}=${value}`)];
  }
  if (spec.kind === 'date' && !isValidDate(value)) {
    return [finding('bad-date', file, line, `${key} is not a valid YYYY-MM-DD date: ${value}`)];
  }
  return [];
}

function fieldFindings(entry) {
  const { record, file, type } = entry;
  const schema = FIELDS[type];
  const missing = (key, spec) => (spec.req === 'R' || (spec.req === 'C' && spec.whenStatus.includes(statusOf(entry))))
    && !OWNED_ELSEWHERE.has(`${type}.${key}`);
  return Object.entries(schema).flatMap(([key, spec]) => {
    if (!Object.hasOwn(record.values, key)) {
      return missing(key, spec) ? [finding('missing-field', file, record.line, `${record.id} missing ${key}`)] : [];
    }
    return checkValue(entry, key, spec);
  });
}

function unknownFields(entry) {
  const known = FIELDS[entry.type];
  const seen = new Set();
  return entry.record.fields.filter((f) => {
    const fresh = !known[f.key] && !seen.has(f.key);
    seen.add(f.key);
    return fresh;
  }).map((f) => finding('unknown-field', entry.file, f.line, f.key));
}

function sectionFindings(entry) {
  const required = BODY_PARTS[entry.type]?.required ?? [];
  return required.filter((part) => !Object.hasOwn(entry.record.parts, part))
    .map((part) => finding('missing-section', entry.file, entry.record.line, `${entry.record.id} missing ${part}`));
}

function closedMismatch(entry) {
  const { record, file, type } = entry;
  if (!FIELDS[type].closed || !validStatus(entry)) return [];
  const terminal = isTerminal(type, statusOf(entry));
  const has = Object.hasOwn(record.values, 'closed');
  if (terminal === has) return [];
  const why = terminal ? 'is terminal but has no closed date' : 'is not terminal but has a closed date';
  return [finding('closed-mismatch', file, record.line, `${record.id} ${why}`)];
}

function blockedMismatch(entry) {
  const { record, file, type } = entry;
  const blockedBy = record.values.blocked_by;
  if (type !== 'task' || blockedBy === undefined) return [];
  const none = blockedBy === 'none';
  if (statusOf(entry) === 'blocked' && none) {
    return [finding('blocked-mismatch', file, record.line, `${record.id} is blocked but blocked_by is none`, 'error')];
  }
  if (['open', 'in_progress'].includes(statusOf(entry)) && !none) {
    return [finding('blocked-mismatch', file, record.line, `${record.id} is ${statusOf(entry)} but blocked_by is ${blockedBy}`, 'warning')];
  }
  return [];
}

function answerFindings(entry) {
  const { record, file, type } = entry;
  const answered = ['answered', 'resolved'].includes(statusOf(entry));
  return type === 'in' && answered && !hasAnswer(record)
    ? [finding('answered-without-answer', file, record.line, `${record.id} is ${statusOf(entry)} but has no answer text`)]
    : [];
}

function archiveFindings(entry) {
  const { record, file, type } = entry;
  if (entry.live || type === 'adr' || isTerminal(type, statusOf(entry))) return [];
  return [finding('archive-non-terminal', file, record.line, `${record.id} has status ${statusOf(entry) ?? 'missing'} in archive`)];
}

/** Every per-record rule for the records that carry a §4 schema. */
export function recordRules({ schemaEntries }) {
  return schemaEntries.flatMap((entry) => [
    ...fieldFindings(entry),
    ...unknownFields(entry),
    ...sectionFindings(entry),
    ...closedMismatch(entry),
    ...blockedMismatch(entry),
    ...answerFindings(entry),
    ...archiveFindings(entry),
  ]);
}
