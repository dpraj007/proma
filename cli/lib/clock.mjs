// Date helpers. All dates are `YYYY-MM-DD` strings; all arithmetic is UTC
// calendar math, so results never depend on the machine's time zone or DST.
import { DATE_RE } from './spec.mjs';

const MS_PER_DAY = 86_400_000;

function toUtc(date) {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

/** True for a real calendar date in `YYYY-MM-DD` form. */
export function isValidDate(value) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const t = new Date(toUtc(value));
  return t.toISOString().slice(0, 10) === value;
}

/**
 * Today's local date as `YYYY-MM-DD`. The `PROMA_TODAY` variable overrides it
 * (tests, reproducible runs) when it holds a valid date; otherwise it is ignored.
 * @param {object} [env=process.env]
 */
export function today(env = process.env) {
  const override = env.PROMA_TODAY;
  if (override && isValidDate(override)) return override;
  const now = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/** Whole days from `from` to `to` (positive if `to` is later); NaN if either is invalid. */
export function daysBetween(from, to) {
  if (!isValidDate(from) || !isValidDate(to)) return NaN;
  return Math.round((toUtc(to) - toUtc(from)) / MS_PER_DAY);
}

/** `date` plus `days` (may be negative); null if `date` is invalid. */
export function addDays(date, days) {
  if (!isValidDate(date)) return null;
  return new Date(toUtc(date) + days * MS_PER_DAY).toISOString().slice(0, 10);
}

/** `YYYY-MM` of a valid date, else null (archive file names, §9). */
export function monthOf(date) {
  return isValidDate(date) ? date.slice(0, 7) : null;
}
