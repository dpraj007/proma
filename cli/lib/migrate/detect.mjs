// Is this project protocol 1.x, 2.x, newer or unrecognisable? (PROTOCOL §21)
import { PROTOCOL_MAJOR, parseVersion } from '../spec.mjs';
import { parseFrontmatter } from '../frontmatter.mjs';

const BOLD_FIELD_RE = /^[-*] \*\*[^*]+:\*\*/m;
const STATUS_SECTION_RE = /^## (?:Active|Completed|Open|Resolved|Closed Epics|Deferred Epics)\s*$/m;

/**
 * Classify the sources from readSources().
 * Returns { kind: 'v1' | 'v2' | 'newer' | 'unknown' | 'none', version }.
 */
export function detectVersion(src) {
  if (!src.state) return { kind: 'none', version: null };
  const fm = parseFrontmatter(src.state.text);
  if (fm.present && fm.closed && Object.hasOwn(fm.values, 'protocol')) {
    const v = parseVersion(fm.values.protocol);
    if (!v) return { kind: 'unknown', version: fm.values.protocol };
    if (v.major === PROTOCOL_MAJOR) return { kind: 'v2', version: fm.values.protocol };
    return { kind: v.major > PROTOCOL_MAJOR ? 'newer' : 'v1', version: fm.values.protocol };
  }
  const others = [src.roadmap, src.backlog, src.inbox].filter(Boolean).map((f) => f.text);
  const v1 = BOLD_FIELD_RE.test(src.state.text) || others.some((t) => STATUS_SECTION_RE.test(t) || BOLD_FIELD_RE.test(t));
  return { kind: v1 ? 'v1' : 'unknown', version: null };
}
