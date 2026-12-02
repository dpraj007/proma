// v1 "Local Extensions" section of ROADMAP.md -> EXTENSIONS.md registry
// records (PROTOCOL §18, Appendix B).
import { CUSTOM_PREFIX_RE, CORE_PREFIXES } from '../spec.mjs';
import { makeDraft, withField, withNote, withPart } from './draft.mjs';
import { pick } from './fields.mjs';
import { oneLine, rep, mergeReports, emptyReport, verbatim, trimBlank } from './util.mjs';

const SPEC = {
  location: ['location', 'file', 'path', 'files', 'directory', 'dir'],
  pattern: ['id_pattern', 'pattern', 'idpattern'],
  meaning: ['meaning', 'description', 'purpose'],
};
const PLACEHOLDER_RE = /NNN|<[^>]+>|\*|\{[^}]+\}|\[[^\]]+\]/;

const unquote = (v) => oneLine(v).replace(/^`+|`+$/g, '').replace(/`/g, '');

/** The first backticked span of a value, else the whole value. */
const firstSpan = (v) => /`([^`]+)`/.exec(v)?.[1] ?? v;

/** `proma/experiments/EXP-NNN-<slug>.md` -> `experiments/`; a concrete file stays a file. */
export function registeredFile(location) {
  const raw = unquote(location).replace(/^\.?\/?proma\//, '').replace(/^\.\//, '');
  if (raw === '' || raw.startsWith('..') || /^[a-zA-Z]:/.test(raw)) return null;
  if (raw.endsWith('/')) return raw;
  if (PLACEHOLDER_RE.test(raw)) return raw.includes('/') ? raw.slice(0, raw.lastIndexOf('/') + 1) : null;
  return /\.md$/i.test(raw) ? raw : `${raw}/`;
}

/** The regex source of an ID pattern if it compiles, else null. */
export function validPattern(text) {
  const src = unquote(text);
  if (src === '') return null;
  try {
    new RegExp(`^(?:${src})$`);
    return src;
  } catch {
    return null;
  }
}

function mapRecord(rec) {
  const prefix = rec.id;
  if (!CUSTOM_PREFIX_RE.test(prefix) || CORE_PREFIXES.includes(prefix)) return { reason: `${prefix} is not a valid custom prefix` };
  const { got, rest } = pick(rec.fields, SPEC);
  const file = got.location ? registeredFile(firstSpan(got.location.value)) : null;
  if (!file) return { reason: `${prefix}: no usable location under proma/` };
  let d = makeDraft('ext', prefix, rec.title || prefix, { file: 'ROADMAP.md', line: rec.line });
  d = withField(d, 'file', file);
  const pattern = got.pattern ? validPattern(firstSpan(got.pattern.value)) : null;
  if (pattern) d = withField(d, 'pattern', pattern);
  if (got.meaning) d = withNote(d, got.meaning.value);
  const original = [...rec.fields.map((f) => f.raw), ...rec.fields.flatMap((f) => f.subs), ...rec.body];
  return { draft: withPart(d, 'Migrated from v1', trimBlank(original)), unused: rest.length };
}

/**
 * Map the "Local Extensions" section of a parsed v1 ROADMAP.
 * Returns { drafts, prose, unmigrated, report }; `prose` are the section's own
 * text lines (kept in the EXTENSIONS preamble).
 */
export function mapExtensions(roadmap) {
  const section = roadmap.sections.find((s) => /local extensions?/i.test(s.title ?? ''));
  if (!section) return { drafts: [], prose: [], unmigrated: [], report: emptyReport(), title: null };
  const results = section.records.map((rec) => ({ rec, r: mapRecord(rec) }));
  const drafts = results.filter(({ r }) => r.draft).map(({ r }) => r.draft);
  const failed = results.filter(({ r }) => !r.draft);
  const unmigrated = failed.map(({ rec }) => verbatim(`ROADMAP.md ## ${section.title}: ${rec.id}`, rec.raw));
  const report = mergeReports(
    rep('dropped', `ROADMAP.md ## ${section.title}`, `${drafts.length} registry record(s) -> EXTENSIONS.md`),
    ...failed.map(({ rec, r }) => rep('warnings', `ROADMAP.md:${rec.line}`, `${r.reason}; kept under ## Unmigrated`)),
  );
  return { drafts, prose: section.text, unmigrated, report, title: section.title };
}
