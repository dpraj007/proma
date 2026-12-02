// Helpers for reading v1 field lists into v2 values.
import { firstDate, idsIn, oneLine, unique } from './util.mjs';
import { pureEmpty } from './vocab.mjs';

/**
 * Pick fields by name: `spec` is { name: [aliases...] }. Returns { got, rest }
 * where `got[name]` is the first matching field and `rest` every other field
 * (duplicates and unknown keys), in file order.
 */
export function pick(fields, spec) {
  const used = new Set();
  const got = {};
  for (const [name, aliases] of Object.entries(spec)) {
    const i = fields.findIndex((f, k) => !used.has(k) && aliases.includes(f.key));
    if (i >= 0) {
      used.add(i);
      got[name] = fields[i];
    }
  }
  return { got, rest: fields.filter((_, k) => !used.has(k)) };
}

/** A one-line value: the field text with its indented continuation lines joined by spaces. */
export const joined = (f) => oneLine([f.value, ...f.subs.map((s) => s.trim())].join(' '));

/** Verbatim continuation lines of picked fields (those not named in `skip`), dedented, for the record body. */
export function pickedSubs(got, skip = []) {
  const lines = Object.entries(got).filter(([name]) => !skip.includes(name)).flatMap(([, f]) => f.subs);
  const indent = Math.min(...lines.filter((l) => l.trim() !== '').map((l) => /^s*/.exec(l)[0].length));
  return lines.map((l) => l.slice(Number.isFinite(indent) ? indent : 0));
}

/** Notes (`key: value`) and verbatim sub-lines for fields that map nowhere. */
export function leftovers(rest) {
  return {
    notes: rest.map((f) => `${f.rawKey}: ${oneLine(f.value)}`.replace(/: $/, '')),
    free: rest.flatMap((f) => f.subs.map((s) => s.replace(/^\s+/, ''))),
  };
}

/**
 * A date field: { date, note }. `date` is the first valid date in the value,
 * `note` repeats the original text when it holds more than the bare date.
 */
export function dateOf(name, f) {
  if (!f || pureEmpty(f.value)) return { date: null, note: null };
  const date = firstDate(f.value);
  const bare = oneLine(f.value) === date;
  return { date, note: bare ? null : `v1 ${name}: ${oneLine(f.value)}` };
}

/** IDs of `prefix` in a value plus whether other text remains once IDs and separators are removed. */
export function idList(value, prefixes) {
  const all = idsIn(value);
  const ids = unique(all.filter((id) => prefixes.some((p) => id.startsWith(`${p}-`))));
  let rest = String(value);
  for (const id of ids) rest = rest.replace(new RegExp(`(?<![A-Za-z0-9-])${id}(?![A-Za-z0-9-])`, 'g'), ' ');
  const residue = oneLine(rest.replace(/[\s,;|&]+|\band\b/gi, ' '));
  return { ids, others: all.filter((id) => !ids.includes(id)), residue };
}

/** `none` for an empty list, else the comma-joined IDs. */
export const joinIds = (ids) => (ids.length === 0 ? 'none' : ids.join(', '));
