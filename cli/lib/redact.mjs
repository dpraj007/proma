// Secret shapes (PROTOCOL §20) and redaction. Shared by the `secret-pattern`
// rule, every finding message and the parser error messages, so no rule can
// echo a secret it merely quoted. Every pattern is linear: no nested
// quantifiers, and the patterns that scan arbitrary prose start only at the
// beginning of a character run (lookbehind) so a long line cannot go quadratic.

export const REDACTED = '[redacted]';
const MAX_SNIPPET = 200;

// `group` is the capture that is the secret (default: the whole match). `hint` is a cheap
// necessary condition (a substring every match contains) that skips the full scan.
const RULES = [
  { name: 'private key', hint: /PRIVATE KEY/, re: /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/ },
  { name: 'AWS access key id', hint: /AKIA|ASIA/, re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { name: 'GitHub token', hint: /gh[pousr]_/, re: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/ },
  { name: 'GitHub token', hint: /github_pat_/, re: /\bgithub_pat_[A-Za-z0-9_]{22,}\b/ },
  { name: 'Slack token', hint: /xox/, re: /\bxox[abprs]-[A-Za-z0-9-]{10,}/ },
  { name: 'API secret key', hint: /sk-/, re: /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}/ },
  { name: 'Google API key', hint: /AIza/, re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: 'Stripe key', hint: /k_(?:live|test)_/, re: /\b[sr]k_(?:live|test)_[0-9A-Za-z]{16,}/ },
  { name: 'JSON web token', hint: /eyJ/, re: /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/ },
  { name: 'URL with credentials', hint: /:\/\//, re: /(?<![a-z0-9+.-])[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:([^\s/@]{3,})@/i, group: 1 },
  {
    name: 'credential assignment',
    hint: /key|secret|token|passw|client/i,
    re: /\b(?:api[_-]?key|secret|token|password|passwd|access[_-]?key|client[_-]?secret)\b["']?[ \t]*[:=][ \t]*["']?([A-Za-z0-9_\-+/=.]{12,})/i,
    group: 1,
    verify: (value) => /\d/.test(value) && /[A-Za-z]/.test(value),
  },
];

// Global + indices flags so every match (and its capture) is found with its position.
const PATTERNS = Object.freeze(RULES.map((rule) => Object.freeze({
  ...rule,
  scan: new RegExp(rule.re.source, `${rule.re.flags}dg`),
})));

/**
 * Every secret-shaped span in `text`: [{ name, rank, start, end }], ordered by position
 * (`rank` is the pattern's index in the rule list).
 * `end` is exclusive. Spans of different patterns may overlap.
 */
export function findSecrets(text) {
  const source = String(text ?? '');
  const spans = PATTERNS.flatMap((p, rank) => (p.hint.test(source) ? [...source.matchAll(p.scan)] : []).flatMap((m) => {
    const [start, end] = p.group ? (m.indices[p.group] ?? [-1, -1]) : m.indices[0];
    const value = p.group ? m[p.group] : m[0];
    return start >= 0 && (!p.verify || p.verify(value)) ? [{ name: p.name, rank, start, end }] : [];
  }));
  return spans.sort((a, b) => a.start - b.start || a.end - b.end);
}

/** The text with every secret-shaped value (all matches, all patterns) replaced by [redacted]. */
export function redactSecrets(text) {
  const source = String(text ?? '');
  const spans = findSecrets(source);
  if (spans.length === 0) return source;
  const pieces = [];
  let at = 0;
  for (const { start, end } of spans) {
    if (end <= at) continue; // swallowed by an earlier, wider span
    pieces.push(source.slice(at, Math.max(at, start)));
    if (start >= at) pieces.push(REDACTED); // a partial overlap extends the previous redaction
    at = end;
  }
  pieces.push(source.slice(at));
  return pieces.join('');
}

/** Redacted, length-capped excerpt of untrusted text for a diagnostic message. */
export function redactedSnippet(text, max = MAX_SNIPPET) {
  const clean = redactSecrets(text);
  return clean.length > max ? `${clean.slice(0, max)}...` : clean;
}
