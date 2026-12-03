// secret-pattern (§20): conservative shapes of common keys and tokens.
// A finding never contains the matched secret: every match is replaced by [redacted]
// (see ../redact.mjs, which also redacts every other finding message).
import { PATHS } from '../spec.mjs';
import { findSecrets, redactSecrets } from '../redact.mjs';
import { finding } from './finding.mjs';

export { redactSecrets };

const SKIP = new Set([PATHS.protocol, PATHS.todo, PATHS.progress]);
const MAX_MESSAGE = 140;

function scanLine(line) {
  const hits = findSecrets(line);
  if (hits.length === 0) return null;
  const first = hits.reduce((best, h) => (h.rank < best.rank ? h : best));
  const text = redactSecrets(line.trim());
  return `${first.name}: ${text.length > MAX_MESSAGE ? `${text.slice(0, MAX_MESSAGE)}...` : text}`;
}

/** secret-pattern over every proma/ file except the vendored spec and derived views. */
export function secrets({ model }) {
  return [...model.files].filter(([path]) => path.startsWith(`${PATHS.dir}/`) && !SKIP.has(path))
    .flatMap(([path, file]) => file.text.split('\n').flatMap((line, i) => {
      const message = scanLine(line);
      return message ? [finding('secret-pattern', path, i + 1, message)] : [];
    }));
}
