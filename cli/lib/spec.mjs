// Single code source for every constant of spec/PROTOCOL.md (protocol 2.0).
// test/unit/spec-drift.test.mjs parses PROTOCOL.md and fails if this file drifts.

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

// --- version (§21) ---------------------------------------------------------
export const PROTOCOL_VERSION = '2.0';
export const PROTOCOL_MAJOR = 2;
export const PROTOCOL_MINOR = 0;

/** '2.1' -> { major: 2, minor: 1 }; anything else -> null. */
export function parseVersion(text) {
  const m = /^(\d+)\.(\d+)$/.exec(String(text ?? '').trim());
  return m ? { major: Number(m[1]), minor: Number(m[2]) } : null;
}

/** The first line of a vendored proma/PROTOCOL.md: `<!-- proma-protocol: 2.0 -->`. */
const PROTOCOL_MARKER_RE = /^<!-- proma-protocol: (\S+) -->/;

/** The version named by the marker on the first line of a vendored PROTOCOL.md's `text`, or null. */
export function protocolMarker(text) {
  const m = PROTOCOL_MARKER_RE.exec(String(text ?? '').split('\n', 1)[0]);
  return m ? m[1] : null;
}

/** Compare two version strings: 'none' | 'minor' | 'major' | 'invalid'. */
export function versionSkew(a, b) {
  const va = parseVersion(a);
  const vb = parseVersion(b);
  if (!va || !vb) return 'invalid';
  if (va.major !== vb.major) return 'major';
  return va.minor !== vb.minor ? 'minor' : 'none';
}

// --- paths (§2) ------------------------------------------------------------
export const PATHS = deepFreeze({
  agents: 'AGENTS.md',
  claude: 'CLAUDE.md',
  geminiMd: 'GEMINI.md',
  gitattributes: '.gitattributes',
  dir: 'proma',
  protocol: 'proma/PROTOCOL.md',
  state: 'proma/STATE.md',
  roadmap: 'proma/ROADMAP.md',
  backlog: 'proma/BACKLOG.md',
  inbox: 'proma/INBOX.md',
  log: 'proma/LOG.md',
  extensions: 'proma/EXTENSIONS.md',
  decisions: 'proma/decisions',
  archive: 'proma/archive',
  todo: 'proma/TODO.md',
  progress: 'proma/PROGRESS.md',
});

export const ARCHIVE_NAME_RE = /^\d{4}-(0[1-9]|1[0-2])\.md$/;
export const GITATTRIBUTES_LINE = 'proma/LOG.md merge=union';

// --- enums (§6) ------------------------------------------------------------
export const ENUMS = deepFreeze({
  taskStatus: ['open', 'in_progress', 'blocked', 'done', 'cancelled'],
  priority: ['critical', 'high', 'normal', 'low'],
  epicStatus: ['open', 'pending_closure', 'closed'],
  inboxStatus: ['open', 'answered', 'resolved'],
  inboxGate: ['decision', 'review', 'signoff', 'resource', 'methodology', 'info'],
  adrStatus: ['proposed', 'accepted', 'rejected', 'superseded'],
  flag: ['none', 'yellow', 'red'],
  handoffState: ['clean', 'mid-edit'],
});

/** Row labels of the §6 enum table -> ENUMS key (used by the drift test). */
export const ENUM_TITLES = deepFreeze({
  'Task status': 'taskStatus',
  Priority: 'priority',
  'Epic status': 'epicStatus',
  'Inbox status': 'inboxStatus',
  'Inbox gate': 'inboxGate',
  'ADR status': 'adrStatus',
  Flag: 'flag',
  'Handoff state': 'handoffState',
});

/** Record types. `in` is the inbox type. */
export const TYPES = deepFreeze(['epic', 'task', 'in', 'adr']);

export const TYPE_INFO = deepFreeze({
  epic: { prefix: 'EPIC', file: PATHS.roadmap, statusEnum: 'epicStatus' },
  task: { prefix: 'TASK', file: PATHS.backlog, statusEnum: 'taskStatus' },
  in: { prefix: 'IN', file: PATHS.inbox, statusEnum: 'inboxStatus' },
  adr: { prefix: 'ADR', file: null, statusEnum: 'adrStatus' },
});

export const CORE_PREFIXES = deepFreeze(['EPIC', 'TASK', 'IN', 'ADR']);
export const PREFIX_TO_TYPE = deepFreeze({ EPIC: 'epic', TASK: 'task', IN: 'in', ADR: 'adr' });

const TERMINAL_STATUSES = deepFreeze({
  task: ['done', 'cancelled'],
  epic: ['closed'],
  in: ['resolved'],
  adr: [],
});

/** True if `status` is terminal for record type `type` (§1). */
export function isTerminal(type, status) {
  return (TERMINAL_STATUSES[type] ?? []).includes(status);
}

/** Legal status transitions (§6). */
export const TRANSITIONS = deepFreeze({
  task: {
    open: ['in_progress', 'blocked', 'cancelled'],
    in_progress: ['done', 'blocked', 'open', 'cancelled'],
    blocked: ['open', 'cancelled'],
    done: [],
    cancelled: [],
  },
  epic: { open: ['pending_closure'], pending_closure: ['closed', 'open'], closed: [] },
  in: { open: ['answered'], answered: ['resolved'], resolved: [] },
  adr: { proposed: ['accepted', 'rejected'], accepted: ['superseded'], rejected: [], superseded: [] },
});

/** A status that does not change is legal; unknown statuses are illegal. */
export function isLegalTransition(type, from, to) {
  if (from === to) return true;
  return (TRANSITIONS[type]?.[from] ?? []).includes(to);
}

// --- IDs (§7) --------------------------------------------------------------
export const ID_PATTERNS = deepFreeze({
  EPIC: { final: /^EPIC-\d{2,}$/, provisional: null },
  TASK: { final: /^TASK-\d{3,}$/, provisional: /^TASK-[a-z][a-z0-9]{0,11}-[1-9]\d*$/ },
  IN: { final: /^IN-\d{3,}$/, provisional: /^IN-[a-z][a-z0-9]{0,11}-[1-9]\d*$/ },
  ADR: { final: /^ADR-\d{3,}$/, provisional: /^ADR-[a-z][a-z0-9]{0,11}-[1-9]\d*$/ },
});
const ID_MIN_WIDTH = deepFreeze({ EPIC: 2, TASK: 3, IN: 3, ADR: 3 });
export const CUSTOM_PREFIX_RE = /^[A-Z]{2,6}$/;
const ID_SHAPE_RE = /^([A-Z]{2,6})-\S+$/;
export const PROVISIONAL_SLUG_MAX = 12;

/**
 * Classify an ID string.
 * kind: 'final' | 'provisional' | 'bad' (core prefix, no pattern matches)
 *       | 'custom' (ID-shaped, non-core prefix) | 'unknown' (not ID-shaped).
 * Returns { id, kind, prefix, type, number?, slug?, n? }.
 */
export function parseId(id) {
  const text = String(id ?? '');
  const shape = ID_SHAPE_RE.exec(text);
  const prefix = shape ? shape[1] : null;
  if (!prefix) return { id: text, kind: 'unknown', prefix: null, type: null };
  const type = PREFIX_TO_TYPE[prefix] ?? null;
  if (!type) return { id: text, kind: 'custom', prefix, type: null };
  const pats = ID_PATTERNS[prefix];
  if (pats.final.test(text)) {
    return { id: text, kind: 'final', prefix, type, number: Number(text.slice(prefix.length + 1)) };
  }
  if (pats.provisional && pats.provisional.test(text)) {
    const rest = text.slice(prefix.length + 1);
    const cut = rest.lastIndexOf('-');
    return { id: text, kind: 'provisional', prefix, type, slug: rest.slice(0, cut), n: Number(rest.slice(cut + 1)) };
  }
  return { id: text, kind: 'bad', prefix, type };
}

/** Format a final ID: formatId('TASK', 9) -> 'TASK-009' (min width per prefix). */
export function formatId(prefix, number) {
  const width = ID_MIN_WIDTH[prefix] ?? 3;
  return `${prefix}-${String(number).padStart(width, '0')}`;
}

/** Total order for IDs: prefix, then final before provisional, then number / slug+n. */
export function compareIds(a, b) {
  const pa = parseId(a);
  const pb = parseId(b);
  if (pa.prefix !== pb.prefix) return String(pa.prefix ?? a).localeCompare(String(pb.prefix ?? b), 'en');
  const rank = (p) => (p.kind === 'final' ? 0 : p.kind === 'provisional' ? 1 : 2);
  if (rank(pa) !== rank(pb)) return rank(pa) - rank(pb);
  if (pa.kind === 'final') return pa.number - pb.number;
  if (pa.kind === 'provisional') return pa.slug.localeCompare(pb.slug, 'en') || pa.n - pb.n;
  return a < b ? -1 : a > b ? 1 : 0;
}

// --- grammar (§2, §3, §10, §14, §15) ---------------------------------------
export const HEADING_RE = /^### (\S+) — (\S.*)$/;
export const FIELD_LINE_RE = /^- ([a-z][a-z0-9_]*):[ \t]+(\S(?:.*\S)?)[ \t]*$/;
export const FIELD_KEY_RE = /^[a-z][a-z0-9_]*$/;
export const PART_HEADING_RE = /^#### (\S[^\n]*)$/; // linear; the captured name still needs `.trim()`
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const AGENT_ID_RE = /^[a-z0-9][a-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._:+-]*$/;
export const AGENT_UNKNOWN = 'unknown';
export const ANSWER_PLACEHOLDER = '<!-- answer below this line -->';
export const BLOCK = deepFreeze({
  start: '<!-- PROMA:START v2 -->',
  end: '<!-- PROMA:END -->',
});
export const BLOCK_START_RE = /<!-- PROMA:START(?: v(\d+))? -->/;
export const VIEW_HEADER = '<!-- DERIVED VIEW — generated by proma render from the record files; do not edit -->';
export const LOG_LINE_RE = /^- (\d{4}-\d{2}-\d{2}) \[(\S+)\] (\S+) ([a-z-]+) — (.+)$/;
export const LOG_EVENTS = deepFreeze([
  'init', 'opened', 'started', 'closed', 'blocked', 'unblocked', 'cancelled', 'answered',
  'resolved', 'archived', 'healed', 'tick', 'handoff', 'note', 'finalized', 'migrated',
]);
export const FLAG_LINE_RE = /^- (yellow|red): (\S+) — (.+)$/;
export const FLAGS_NONE_LINE = '- none';

// --- thresholds (§9) and budgets (§19) -------------------------------------
export const THRESHOLDS = deepFreeze({
  inboxYellowDays: 3,
  inboxRedDays: 7,
  staleTaskDays: 7,
  archiveAfterDays: 7,
  recentLogLines: 10,
});
export const BUDGETS = deepFreeze({
  stateBytes: 8 * 1024,
  agentsBlockStartBytes: 20 * 1024,
  blockLines: 20,
  blockBytes: 1536,
  skillLines: 150,
});

// --- record fields (§4). req: R required, C conditional, O optional ---------
// kind: enum | date | id | blocked_by | idlist | text
// whenStatus: statuses that make a 'C' field required; iff: field must be
// absent otherwise (closed-mismatch).
const f = (req, kind, extra = {}) => ({ req, kind, ...extra });
export const FIELDS = deepFreeze({
  task: {
    status: f('R', 'enum', { enum: 'taskStatus' }),
    epic: f('R', 'id', { prefix: 'EPIC' }),
    priority: f('R', 'enum', { enum: 'priority' }),
    blocked_by: f('R', 'blocked_by'),
    opened: f('R', 'date'),
    closed: f('C', 'date', { whenStatus: ['done', 'cancelled'], iff: true }),
    summary: f('O', 'text'),
    outcome: f('O', 'text'),
    flag: f('O', 'enum', { enum: 'flag' }),
    note: f('O', 'text'),
  },
  epic: {
    status: f('R', 'enum', { enum: 'epicStatus' }),
    opened: f('R', 'date'),
    closed: f('C', 'date', { whenStatus: ['closed'], iff: true }),
    signoff: f('C', 'id', { prefix: 'IN', whenStatus: ['pending_closure', 'closed'], iff: false }),
    note: f('O', 'text'),
  },
  in: {
    status: f('R', 'enum', { enum: 'inboxStatus' }),
    gate: f('R', 'enum', { enum: 'inboxGate' }),
    opened: f('R', 'date'),
    affects: f('R', 'idlist'),
    answered: f('C', 'date', { whenStatus: ['answered', 'resolved'], iff: false }),
    closed: f('C', 'date', { whenStatus: ['resolved'], iff: true }),
    flag: f('O', 'enum', { enum: 'flag' }),
    note: f('O', 'text'),
  },
  adr: {
    status: f('R', 'enum', { enum: 'adrStatus' }),
    opened: f('R', 'date'),
    affects: f('R', 'idlist'),
    superseded_by: f('C', 'id', { prefix: 'ADR', whenStatus: ['superseded'], iff: false }),
    note: f('O', 'text'),
  },
  extension: {
    file: f('R', 'text'),
    pattern: f('O', 'text'),
    note: f('O', 'text'),
  },
});

/** Required `####` body parts per record type (§4). */
export const BODY_PARTS = deepFreeze({
  epic: { required: ['Exit criteria'], optional: [] },
  in: { required: ['Question', 'Answer'], optional: ['Context'] },
  adr: { required: ['Context', 'Decision', 'Consequences'], optional: ['Options'] },
  task: { required: [], optional: [] },
});

// --- STATE.md (§5) ----------------------------------------------------------
// neutral: value self-heal writes for a missing key (§9 step 7).
export const STATE_KEYS = deepFreeze([
  { key: 'protocol', kind: 'version', neutral: PROTOCOL_VERSION },
  { key: 'project', kind: 'text', neutral: 'unknown' },
  { key: 'current_epic', kind: 'pointer', prefix: 'EPIC', neutral: 'none' },
  { key: 'current_task', kind: 'pointer', prefix: 'TASK', neutral: 'none' },
  { key: 'task_started', kind: 'date_or_none', neutral: 'none' },
  { key: 'last_tick', kind: 'date', neutral: 'none' },
  { key: 'tick_count', kind: 'int', neutral: '0' },
  { key: 'last_agent', kind: 'agent', neutral: 'unknown' },
]);
export const STATE_KEY_NAMES = deepFreeze(STATE_KEYS.map((k) => k.key));

export const HANDOFF_FIELDS = deepFreeze([
  { key: 'agent', kind: 'agent' },
  { key: 'task', kind: 'pointer', prefix: 'TASK' },
  { key: 'state', kind: 'enum', enum: 'handoffState' },
  { key: 'next', kind: 'text' },
  { key: 'uncommitted', kind: 'text' },
]);
export const HANDOFF_FIELD_NAMES = deepFreeze(HANDOFF_FIELDS.map((k) => k.key));

// --- check rules (§22). severities: possible severities; strict: severity under --strict
const r = (name, severities, section, strict = null) => ({ name, severities, section, strict });
export const RULES = deepFreeze([
  r('missing-file', ['error'], '2'),
  r('malformed-frontmatter', ['error'], '5'),
  r('missing-frontmatter-field', ['error'], '5'),
  r('unknown-field', ['warning'], '4, 5'),
  r('duplicate-key', ['error'], '3'),
  r('malformed-record', ['error'], '3'),
  r('record-in-wrong-file', ['error'], '2'),
  r('status-section', ['warning'], '3'),
  r('missing-field', ['error'], '4'),
  r('missing-section', ['error'], '4'),
  r('bad-enum', ['error'], '6'),
  r('bad-date', ['error'], '3'),
  r('bad-id', ['error'], '7'),
  r('duplicate-id', ['error'], '7'),
  r('duplicate-id-archive', ['error'], '7'),
  r('unregistered-prefix', ['warning'], '18'),
  r('provisional-id', ['warning'], '7, 17', 'error'),
  r('bad-blocked-by', ['error'], '4, 7'),
  r('epic-in-blocked-by', ['error'], '4'),
  r('dangling-blocked-by', ['error'], '7'),
  r('dangling-ref', ['error'], '7'),
  r('blocked-mismatch', ['error', 'warning'], '4'),
  r('closed-mismatch', ['error'], '4'),
  r('illegal-transition', ['error'], '6'),
  r('answered-without-answer', ['error'], '10'),
  r('epic-signoff-missing', ['error'], '11'),
  r('epic-open-tasks', ['error'], '11'),
  r('bad-pointer', ['error'], '5'),
  r('bad-handoff', ['error'], '5'),
  r('bad-agent', ['warning'], '15'),
  r('adr-filename-mismatch', ['error'], '12'),
  r('archive-non-terminal', ['error'], '9'),
  r('bad-archive-name', ['warning'], '9'),
  r('log-malformed', ['warning'], '14'),
  r('stale-view', ['warning'], '13'),
  r('budget-state', ['warning'], '19'),
  r('budget-agents-block', ['warning'], '19'),
  r('block-missing', ['warning'], '2'),
  r('protocol-skew', ['error', 'warning'], '21'),
  r('unmigrated-content', ['warning'], 'App. B'),
  r('secret-pattern', ['warning'], '20'),
]);
export const RULE_NAMES = deepFreeze(RULES.map((x) => x.name));

/** Look up a rule by name; undefined if unknown. */
export function ruleInfo(name) {
  return RULES.find((x) => x.name === name);
}

/** Parse one LOG event line (§14) -> { date, agent, subject, event, text } | null. */
export function parseLogLine(line) {
  const m = LOG_LINE_RE.exec(line);
  return m ? { date: m[1], agent: m[2], subject: m[3], event: m[4], text: m[5] } : null;
}

/** Format a LOG event line; subject defaults to '-' (project-wide). */
export function formatLogLine({ date, agent, subject = '-', event, text }) {
  return `- ${date} [${agent}] ${subject} ${event} — ${text}`;
}

// --- ADR file names (§12) ----------------------------------------------------
const ADR_FILE_FINAL_RE = /^(ADR-\d{3,})-(.+)\.md$/;
const ADR_FILE_PROV_RE = /^(ADR-[a-z][a-z0-9]{0,11}-[1-9]\d*)-(.+)\.md$/;
const ADR_SLUG_MAX = 50;

/** Lowercase hyphenated slug of a title, at most 50 characters (§12). */
export function slugify(title) {
  return String(title).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, ADR_SLUG_MAX).replace(/-+$/, '');
}

/** 'ADR-003-use-x.md' -> { id: 'ADR-003', slug: 'use-x' }; null if the name has no ADR ID. */
export function parseAdrFilename(name) {
  const m = ADR_FILE_FINAL_RE.exec(name) ?? ADR_FILE_PROV_RE.exec(name);
  return m ? { id: m[1], slug: m[2] } : null;
}

/** File name for an ADR: adrFilename('ADR-003', 'Use X!') -> 'ADR-003-use-x.md'. */
export function adrFilename(id, title) {
  return `${id}-${slugify(title)}.md`;
}
