// Small pure helpers shared by the migrate modules (text, dates, IDs, fences).
import { isValidDate } from '../clock.mjs';

const DATE_RE_G = /(?<!\d)(\d{4}-\d{2}-\d{2})(?!\d)/g;
const ID_RE_G = /(?<![A-Za-z0-9-])(?:EPIC|TASK|IN|ADR)-\d+(?![A-Za-z0-9-])/g;

/** Collapse whitespace and control characters into a single trimmed line. */
export const oneLine = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Every valid YYYY-MM-DD date in `text`, in order. */
export const datesIn = (text) => [...String(text ?? '').matchAll(DATE_RE_G)].map((m) => m[1]).filter(isValidDate);

/** First valid date in `text`, or null. */
export const firstDate = (text) => datesIn(text)[0] ?? null;

/** Every core-prefix ID in `text` (unique, in order of appearance). */
export const idsIn = (text) => [...new Set(String(text ?? '').match(ID_RE_G) ?? [])];

/** Prefix of an ID such as `TASK-012` (`TASK`), or null. */
export const prefixOf = (id) => /^([A-Z]{2,6})-/.exec(id)?.[1] ?? null;

/** Horizontal rule line (`---`, `***`, `___`). */
export const isHr = (line) => /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line);

/** Italic or bold-italic filler such as `_(Items move here)_` or `_none_`. */
export const isFiller = (line) => /^\s*_\(.*\)_\s*$/.test(line) || /^\s*_none_\s*$/.test(line);

/** Remove blank lines from both ends. */
export function trimBlank(lines) {
  let a = 0;
  let b = lines.length;
  while (a < b && lines[a].trim() === '') a += 1;
  while (b > a && lines[b - 1].trim() === '') b -= 1;
  return lines.slice(a, b);
}

/** Remove trailing blank and horizontal-rule lines. */
export function trimTrailingRules(lines) {
  let b = lines.length;
  while (b > 0 && (lines[b - 1].trim() === '' || isHr(lines[b - 1]))) b -= 1;
  return lines.slice(0, b);
}

/** A backtick fence longer than any backtick run that starts a line of `lines`. */
export function fenceFor(lines) {
  const longest = lines.reduce((n, l) => Math.max(n, /^\s*(`+)/.exec(l)?.[1].length ?? 0), 0);
  return '`'.repeat(Math.max(3, longest + 1));
}

/**
 * Verbatim content as a labelled fenced block, so no line in it can be read
 * as a heading, record or field (PROTOCOL §2). Returns lines.
 */
export function verbatim(label, lines) {
  const body = trimBlank(lines);
  const fence = fenceFor(body);
  return [`**${label}**`, '', `${fence}text`, ...body, fence];
}

/** Unique values, first occurrence wins. */
export const unique = (list) => [...new Set(list)];

/** Split a list-like value on `|`, `,`, `;` and the word "and". */
export const splitList = (value) => String(value ?? '').split(/\s*(?:\||,|;|\band\b)\s*/i).map((s) => s.trim()).filter(Boolean);

/** Whitespace-normalised text used for comparisons. */
export const squash = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** Frozen empty report slice. */
export const emptyReport = () => ({ mapped: [], notes: [], unmigrated: [], dropped: [], warnings: [] });

/** Merge report slices (arrays are concatenated). */
export function mergeReports(...parts) {
  const out = emptyReport();
  for (const p of parts) for (const k of Object.keys(out)) out[k] = [...out[k], ...(p?.[k] ?? [])];
  return out;
}

/** A report slice holding a single entry of `kind`. */
export const rep = (kind, where, text) => ({ ...emptyReport(), [kind]: [{ where, text }] });
