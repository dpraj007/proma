// Immutable v2 record drafts: built by the mappers, repaired by reconcile,
// serialised once at the end.
import { ANSWER_PLACEHOLDER } from '../spec.mjs';
import { oneLine, trimBlank } from './util.mjs';

const ORDER = {
  task: ['status', 'epic', 'priority', 'blocked_by', 'opened', 'closed', 'summary', 'outcome', 'flag'],
  epic: ['status', 'opened', 'closed', 'signoff'],
  in: ['status', 'gate', 'opened', 'affects', 'answered', 'closed', 'flag'],
  adr: ['status', 'opened', 'affects', 'superseded_by'],
  ext: ['file', 'pattern'],
};

/** A fresh draft. `src` says where the record came from (for the report). */
export const makeDraft = (type, id, title, src = {}) => ({
  type, id, title: oneLine(title) || id, src, fields: [], notes: [], free: [], parts: [],
});

/** Value of field `key`, or undefined. */
export const field = (d, key) => d.fields.find(([k]) => k === key)?.[1];

/** New draft with `key` set (replacing any earlier value). */
export const withField = (d, key, value) => ({ ...d, fields: [...d.fields.filter(([k]) => k !== key), [key, oneLine(value)]] });

/** New draft without `key`. */
export const withoutField = (d, key) => ({ ...d, fields: d.fields.filter(([k]) => k !== key) });

/** New draft with one more note part (blank notes are ignored). */
export const withNote = (d, text) => (oneLine(text) === '' ? d : { ...d, notes: [...d.notes, oneLine(text)] });

/** New draft with the free-prose lines replaced. */
export const withFree = (d, lines) => ({ ...d, free: lines });

/** New draft with a `####` part set (replacing a part of the same name). */
export const withPart = (d, name, lines) => ({ ...d, parts: [...d.parts.filter((p) => p.name !== name), { name, lines }] });

/** Lines of the part `name`, or undefined. */
export const partLines = (d, name) => d.parts.find((p) => p.name === name)?.lines;

/** Answer part lines: the placeholder first, then the answer text. */
export const answerLines = (text) => [ANSWER_PLACEHOLDER, ...trimBlank(text)];

/** Field lines of a draft in canonical order, then the note. */
function fieldLines(d) {
  const order = ORDER[d.type] ?? [];
  const known = order.flatMap((k) => d.fields.filter(([key]) => key === k));
  const extra = d.fields.filter(([k]) => !order.includes(k));
  const note = d.notes.length > 0 ? [['note', d.notes.join('; ')]] : [];
  return [...known, ...extra, ...note].map(([k, v]) => `- ${k}: ${v}`);
}

/** The record as markdown lines (heading, fields, free prose, parts). */
export function renderDraft(d) {
  const out = [`### ${d.id} — ${d.title}`, ...fieldLines(d)];
  const free = trimBlank(d.free);
  if (free.length > 0) out.push('', ...free);
  for (const p of d.parts) out.push('', `#### ${p.name}`, ...trimBlank(p.lines));
  return out;
}

/** Records separated by one blank line; '' for none. */
export const renderDrafts = (drafts) => drafts.map((d) => renderDraft(d).join('\n')).join('\n\n');
