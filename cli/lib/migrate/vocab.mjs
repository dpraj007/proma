// v1 free-text vocabulary -> v2 enum values (PROTOCOL Appendix B).
import { oneLine } from './util.mjs';

const EMOJI_WORDS = [
  [/[✅✔☑🏆🎉]/gu, ' done '],
  [/[❌✖🗑]/gu, ' cancelled '],
  [/[⛔🚫]/gu, ' blocked '],
];

/** Lower-case word tokens of a status text; emoji become words, `in progress` becomes `in_progress`. */
export function tokens(text) {
  let t = String(text ?? '');
  for (const [re, word] of EMOJI_WORDS) t = t.replace(re, word);
  t = t.toLowerCase().replace(/\bin[\s-]+progress\b/g, 'in_progress').replace(/\bon[\s-]+hold\b/g, 'on_hold')
    .replace(/\bpending[\s-]+closure\b/g, 'pending_closure').replace(/\bto[\s-]+do\b/g, 'todo')
    .replace(/\bnot[\s-]+started\b/g, 'not_started').replace(/\bunder[\s-]+review\b/g, 'under_review');
  return t.replace(/[^a-z0-9_'\s]/g, ' ').split(/\s+/).filter(Boolean);
}

/** Build a token -> value lookup from { value: [synonyms] }. */
const lookup = (table) => new Map(Object.entries(table).flatMap(([value, words]) => words.map((w) => [w, value])));

const TASK = lookup({
  done: ['done', 'complete', 'completed', 'shipped', 'finished', 'merged', 'closed', 'resolved'],
  in_progress: ['in_progress', 'inprogress', 'wip', 'active', 'started', 'doing', 'ongoing'],
  blocked: ['blocked', 'waiting', 'stuck', 'on_hold'],
  cancelled: ['cancelled', 'canceled', 'dropped', 'abandoned', 'wontfix', 'obsolete', 'skipped'],
  open: ['open', 'pending', 'todo', 'new', 'backlog', 'queued', 'ready', 'planned', 'draft', 'not_started', 'deferred'],
});
const EPIC = lookup({
  pending_closure: ['pending_closure', 'closing'],
  closed: ['closed', 'done', 'complete', 'completed', 'shipped', 'finished'],
  open: ['open', 'active', 'planned', 'pending', 'draft', 'new', 'in_progress', 'on_hold', 'hold', 'deferred', 'paused', 'backlog',
    'cancelled', 'canceled', 'abandoned', 'dropped'],
});
const INBOX = lookup({
  open: ['open', 'pending', 'new', 'waiting', 'unanswered', 'asked'],
  answered: ['answered'],
  resolved: ['resolved', 'closed', 'done', 'consumed', 'applied'],
});
const ADR = lookup({
  accepted: ['accepted', 'approved', 'adopted', 'active', 'decided', 'final'],
  proposed: ['proposed', 'draft', 'pending', 'open', 'tbd', 'review', 'under_review'],
  rejected: ['rejected', 'declined', 'denied'],
  superseded: ['superseded', 'replaced', 'deprecated', 'obsolete'],
});
const TABLES = { task: TASK, epic: EPIC, in: INBOX, adr: ADR };

/** First recognised status token of `text` for `type` (task|epic|in|adr), or null. */
export function statusOf(type, text) {
  const table = TABLES[type];
  for (const w of tokens(text)) if (table.has(w)) return table.get(w);
  return null;
}

/** True when the original text is exactly the bare enum value (no note needed). */
export const isBare = (text, value) => oneLine(text).toLowerCase() === value;

const PRIORITY = lookup({
  critical: ['critical', 'p0', 'urgent', 'blocker', 'crit'],
  high: ['high', 'p1', 'important'],
  normal: ['normal', 'p2', 'medium', 'med', 'mid', 'default', 'regular'],
  low: ['low', 'p3', 'minor', 'trivial', 'nice'],
});

/** First priority token of `text` (P0..P3 included) or null. */
export function priorityOf(text) {
  const first = tokens(text)[0];
  return first && PRIORITY.has(first) ? PRIORITY.get(first) : null;
}

const GATE = { scope: 'decision', delivery: 'signoff', external: 'decision', budget: 'resource', destructive: 'decision', advisory: 'info' };
const V2_GATES = ['decision', 'review', 'signoff', 'resource', 'methodology', 'info'];

/** Gate mapping: { gate, exact } where `exact` is false when the value fell back to `decision`. */
export function gateOf(text) {
  const first = tokens(text)[0];
  if (first && V2_GATES.includes(first)) return { gate: first, exact: true };
  if (first && Object.hasOwn(GATE, first)) return { gate: GATE[first], exact: true };
  return { gate: 'decision', exact: false };
}

/** Flag text -> `yellow` | `red` | null. */
export function flagOf(text) {
  const t = String(text ?? '');
  if (/🔴|\bred\b/iu.test(t)) return 'red';
  if (/🟡|\byellow\b/iu.test(t)) return 'yellow';
  return null;
}

/** True only for a bare placeholder: `(none)`, `none`, empty. A placeholder with prose still counts as text. */
export function pureEmpty(value) {
  const e = emptyValue(value);
  return e.empty && e.prose === '';
}

/** True for values that mean "nothing here": empty, `(none)`, `none`, `(empty - prose)`, `-`. */
export function emptyValue(value) {
  const v = oneLine(value);
  if (v === '' || /^(?:none|n\/a|-|—|–|tbd)$/i.test(v)) return { empty: true, prose: '' };
  const m = /^\(\s*(?:none|empty|n\/a|tbd|not set|unset|filled on completion|filled in on completion)\s*(?:[—–-]+\s*(.+?))?\s*\)$/i.exec(v);
  return m ? { empty: true, prose: m[1] ?? '' } : { empty: false, prose: '' };
}
