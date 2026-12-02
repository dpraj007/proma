// secret-pattern (§20): conservative shapes of common keys and tokens.
// A finding never contains the matched secret: it is replaced by [redacted].
import { PATHS } from '../spec.mjs';
import { finding } from './finding.mjs';

const SKIP = new Set([PATHS.protocol, PATHS.todo, PATHS.progress]);
const MAX_MESSAGE = 140;

// `secret` is the capture group that gets redacted (default: the whole match).
const PATTERNS = Object.freeze([
  { name: 'private key', re: /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/ },
  { name: 'AWS access key id', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { name: 'GitHub token', re: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/ },
  { name: 'GitHub token', re: /\bgithub_pat_[A-Za-z0-9_]{22,}\b/ },
  { name: 'Slack token', re: /\bxox[abprs]-[A-Za-z0-9-]{10,}/ },
  { name: 'API secret key', re: /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}/ },
  { name: 'Google API key', re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: 'Stripe key', re: /\b[sr]k_(?:live|test)_[0-9A-Za-z]{16,}/ },
  { name: 'JSON web token', re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/ },
  { name: 'URL with credentials', re: /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:([^\s/@]{3,})@/i, group: 1 },
  {
    name: 'credential assignment',
    re: /\b(?:api[_-]?key|secret|token|password|passwd|access[_-]?key|client[_-]?secret)\b["']?\s*[:=]\s*["']?([A-Za-z0-9_\-+/=.]{12,})/i,
    group: 1,
    verify: (value) => /\d/.test(value) && /[A-Za-z]/.test(value),
  },
]);

function matchOf(pattern, line) {
  const m = pattern.re.exec(line);
  if (!m) return null;
  const value = pattern.group ? m[pattern.group] : m[0];
  if (pattern.verify && !pattern.verify(value)) return null;
  return { name: pattern.name, value };
}

/** Replace every secret-shaped value on the line with [redacted]. */
function redact(line, hits) {
  return hits.reduce((text, hit) => text.split(hit.value).join('[redacted]'), line);
}

function scanLine(line) {
  const hits = PATTERNS.map((p) => matchOf(p, line)).filter(Boolean);
  if (hits.length === 0) return null;
  const text = redact(line.trim(), hits);
  return `${hits[0].name}: ${text.length > MAX_MESSAGE ? `${text.slice(0, MAX_MESSAGE)}...` : text}`;
}

/** secret-pattern over every proma/ file except the vendored spec and derived views. */
export function secrets({ model }) {
  return [...model.files].filter(([path]) => path.startsWith(`${PATHS.dir}/`) && !SKIP.has(path))
    .flatMap(([path, file]) => file.text.split('\n').flatMap((line, i) => {
      const message = scanLine(line);
      return message ? [finding('secret-pattern', path, i + 1, message)] : [];
    }));
}
