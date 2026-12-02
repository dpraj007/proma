// LOG.md helpers (PROTOCOL §14): the file is append-only, so the only write
// helper appends. Existing lines are never touched.
import { formatLogLine } from './spec.mjs';

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Return `text` with `entries` appended as new lines. An entry is a ready
 * line string or { date, agent, subject?, event, text }. Adds the missing
 * trailing newline first; existing lines are byte-identical.
 */
export function appendLogLines(text, entries) {
  if (entries.length === 0) return text;
  const lines = entries.map((e) => (typeof e === 'string' ? e : formatLogLine(e)));
  const base = text === '' || text.endsWith('\n') ? text : `${text}\n`;
  return `${base}${lines.join('\n')}\n`;
}

const TOKEN_CHARS = /[A-Za-z0-9-]+/g;
const PLAIN_ID_RE = /^[A-Za-z0-9-]+$/;
const indexCache = new WeakMap();

/** Newest date per whole token, for the parsed LOG lines of `log` (built once per log object). */
function mentionIndex(log) {
  const cached = indexCache.get(log);
  if (cached) return cached;
  const newest = new Map();
  for (const l of log.lines) {
    if (!l.parsed) continue;
    for (const token of new Set(l.text.match(TOKEN_CHARS) ?? [])) {
      if ((newest.get(token) ?? '') < l.parsed.date) newest.set(token, l.parsed.date);
    }
  }
  indexCache.set(log, newest);
  return newest;
}

/** Slow path for ids that contain characters outside [A-Za-z0-9-]. */
function scanMentions(log, id) {
  const token = new RegExp(`(^|[^A-Za-z0-9-])${escapeRegex(id)}($|[^A-Za-z0-9-])`);
  const dates = log.lines.filter((l) => l.parsed && token.test(l.text)).map((l) => l.parsed.date);
  return dates.length ? dates.reduce((a, b) => (a > b ? a : b)) : null;
}

/**
 * Newest date among the parsed LOG lines of `log` (the model's `log` object)
 * whose text names `id` as a whole token; null if none. Ordinary IDs use a
 * per-log token index (linear for any number of lookups).
 */
export function newestMentionDate(log, id) {
  return PLAIN_ID_RE.test(id) ? (mentionIndex(log).get(id) ?? null) : scanMentions(log, id);
}
