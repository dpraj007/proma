// A quick scan for JSON that JSON.parse + JSON.stringify would NOT reproduce
// value for value. gemini-settings.mjs re-serializes the whole settings file, so
// it must refuse when that would change data other than its own edit.
// Only valid JSON is scanned (JSON.parse has already accepted it).

const NUMBER_RE = /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y;

/** Index of the closing quote of the string that opens at `start`. */
function stringEnd(raw, start) {
  let i = start + 1;
  while (i < raw.length && raw[i] !== '"') i += raw[i] === '\\' ? 2 : 1;
  return i;
}

/** A number token that JSON.stringify(Number(token)) spells differently (1.0, 1e3, -0, > 2^53). */
function numberReason(token) {
  const out = JSON.stringify(Number(token));
  return out === token ? null : `number ${token} would be rewritten as ${out}`;
}

/**
 * Reasons why re-serializing `raw` would change data (empty when it is safe):
 * numbers that do not survive a Number round trip, and duplicate object keys.
 * @param {string} raw LF text of a JSON document
 * @returns {string[]}
 */
export function lossyReasons(raw) {
  const reasons = [];
  const stack = [];
  const top = () => stack[stack.length - 1];
  let i = 0;
  while (i < raw.length) {
    const c = raw[i];
    if (c === '"') {
      const end = stringEnd(raw, i);
      const scope = top();
      if (scope && scope.keys && scope.expectKey) {
        const key = JSON.parse(raw.slice(i, end + 1));
        if (scope.keys.has(key)) reasons.push(`duplicate key "${key}"`);
        scope.keys.add(key);
        scope.expectKey = false;
      }
      i = end + 1;
    } else if (c === '{') {
      stack.push({ keys: new Set(), expectKey: true });
      i += 1;
    } else if (c === '[') {
      stack.push({ keys: null, expectKey: false });
      i += 1;
    } else if (c === '}' || c === ']') {
      stack.pop();
      i += 1;
    } else if (c === ',') {
      if (top() && top().keys) top().expectKey = true;
      i += 1;
    } else if (c === '-' || (c >= '0' && c <= '9')) {
      NUMBER_RE.lastIndex = i;
      const m = NUMBER_RE.exec(raw);
      const reason = numberReason(m[0]);
      if (reason) reasons.push(reason);
      i += m[0].length;
    } else {
      i += 1;
    }
  }
  return [...new Set(reasons)];
}
