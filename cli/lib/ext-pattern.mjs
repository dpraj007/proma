// EXTENSIONS.md `pattern:` values (PROTOCOL §18) come from the project, so they
// are untrusted: handing them to `new RegExp` allows catastrophic backtracking.
// This module accepts a small grammar and matches it with a memoized matcher
// that cannot backtrack exponentially:
//
//   pattern := item+                       (at most 64 characters)
//   item    := atom quantifier?
//   atom    := literal | `\d` | `\` punctuation | `[` class `]`
//   literal := [A-Za-z0-9_-]
//   class   := ( literal | literal-literal )+       e.g. [A-Za-z0-9-]
//   quantifier := `+` | `*` | `?` | `{n}` | `{n,}` | `{n,m}`    (n, m <= 64)
//
// No groups, alternation, backreferences, anchors or lookaround.

export const MAX_PATTERN_LENGTH = 64;
export const MAX_ID_LENGTH = 64;
const MAX_REPEAT = 64;
const LITERAL_RE = /^[A-Za-z0-9_-]$/;
const ESCAPABLE_RE = /^[./:#@~=!%&,;<>'"` ]$|^[-_]$/;

const isDigit = (c) => c >= '0' && c <= '9';

/** Parse a `[...]` class starting at `at`; returns { test, next } or { error }. */
function parseClass(src, at) {
  const close = src.indexOf(']', at);
  if (close < 0) return { error: 'unterminated character class' };
  const body = src.slice(at + 1, close);
  const ranges = [];
  for (let i = 0; i < body.length; i += 1) {
    const lo = body[i];
    const isRange = body[i + 1] === '-' && i + 2 < body.length;
    const hi = isRange ? body[i + 2] : lo;
    if (!LITERAL_RE.test(lo) || !LITERAL_RE.test(hi) || lo > hi) return { error: `unsupported character class [${body}]` };
    ranges.push([lo, hi]);
    i += isRange ? 2 : 0;
  }
  if (ranges.length === 0) return { error: 'empty character class' };
  return { test: (c) => ranges.some(([lo, hi]) => c >= lo && c <= hi), next: close + 1 };
}

/** Parse one atom at `at`; returns { test, next } or { error }. */
function parseAtom(src, at) {
  const c = src[at];
  if (c === '[') return parseClass(src, at);
  if (c === '\\') {
    const e = src[at + 1];
    if (e === 'd') return { test: isDigit, next: at + 2 };
    if (e !== undefined && ESCAPABLE_RE.test(e)) return { test: (x) => x === e, next: at + 2 };
    return { error: `unsupported escape \\${e ?? ''}` };
  }
  if (LITERAL_RE.test(c)) return { test: (x) => x === c, next: at + 1 };
  return { error: `unsupported character "${c}" (groups, alternation and wildcards are not allowed)` };
}

/** Parse an optional quantifier at `at`; returns { min, max, next } or { error }. */
function parseQuantifier(src, at) {
  const c = src[at];
  if (c === '+') return { min: 1, max: Infinity, next: at + 1 };
  if (c === '*') return { min: 0, max: Infinity, next: at + 1 };
  if (c === '?') return { min: 0, max: 1, next: at + 1 };
  if (c !== '{') return { min: 1, max: 1, next: at };
  const m = /^\{(\d{1,2})(?:(,)(\d{1,2})?)?\}/.exec(src.slice(at, at + 8));
  if (!m) return { error: 'bad {n,m} quantifier' };
  const min = Number(m[1]);
  const max = m[2] ? (m[3] === undefined ? Infinity : Number(m[3])) : min;
  if (min > MAX_REPEAT || (max !== Infinity && (max > MAX_REPEAT || max < min))) return { error: 'bad {n,m} quantifier' };
  return { min, max, next: at + m[0].length };
}

function parseItems(src) {
  const items = [];
  for (let at = 0; at < src.length;) {
    const atom = parseAtom(src, at);
    if (atom.error) return { error: atom.error };
    const q = parseQuantifier(src, atom.next);
    if (q.error) return { error: q.error };
    if ('+*?{'.includes(src[q.next] ?? ' ')) return { error: 'a quantifier must follow a single character or class' };
    items.push({ test: atom.test, min: q.min, max: q.max });
    at = q.next;
  }
  return { items };
}

/** Whole-string match of `items` against `id`, memoizing failed (item, position) states. */
function matches(items, id) {
  const failed = new Set();
  const walk = (i, pos) => {
    if (i === items.length) return pos === id.length;
    const key = i * (MAX_ID_LENGTH + 2) + pos;
    if (failed.has(key)) return false;
    const { test, min, max } = items[i];
    let run = 0;
    while (run < max && pos + run < id.length && test(id[pos + run])) run += 1;
    for (let take = min; take <= run; take += 1) if (walk(i + 1, pos + take)) return true;
    failed.add(key);
    return false;
  };
  return walk(0, 0);
}

/**
 * Compile an extension ID pattern.
 * @returns {{ matcher: { test(id: string): boolean } | null, error: string | null }}
 * `matcher.test` is anchored (whole ID) and returns false for IDs longer than 64 characters.
 */
export function compileExtensionPattern(source) {
  const text = String(source);
  if (text === '') return { matcher: null, error: 'empty pattern' };
  if (text.length > MAX_PATTERN_LENGTH) return { matcher: null, error: `pattern longer than ${MAX_PATTERN_LENGTH} characters` };
  const parsed = parseItems(text);
  if (parsed.error) return { matcher: null, error: parsed.error };
  const matcher = Object.freeze({
    test: (id) => typeof id === 'string' && id.length <= MAX_ID_LENGTH && matches(parsed.items, id),
  });
  return { matcher, error: null };
}
