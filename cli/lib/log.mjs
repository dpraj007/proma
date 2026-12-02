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

/**
 * Newest date among the parsed LOG lines of `log` (the model's `log` object)
 * whose text names `id` as a whole token; null if none.
 */
export function newestMentionDate(log, id) {
  const token = new RegExp(`(^|[^A-Za-z0-9-])${escapeRegex(id)}($|[^A-Za-z0-9-])`);
  const dates = log.lines.filter((l) => l.parsed && token.test(l.text)).map((l) => l.parsed.date);
  return dates.length ? dates.reduce((a, b) => (a > b ? a : b)) : null;
}
