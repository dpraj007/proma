// STATE.md rules (§5, §15, §21): frontmatter, pointers, flags, handoff, protocol skew.
import {
  PATHS, STATE_KEYS, STATE_KEY_NAMES, HANDOFF_FIELDS, HANDOFF_FIELD_NAMES, ENUMS, BUDGETS,
  AGENT_ID_RE, AGENT_UNKNOWN, PROTOCOL_VERSION, RULE_NAMES, isTerminal, parseId, parseVersion, versionSkew,
} from '../spec.mjs';
import { isValidDate } from '../clock.mjs';
import { finding } from './finding.mjs';

const FILE = PATHS.state;
const validAgent = (v) => v === AGENT_UNKNOWN || AGENT_ID_RE.test(v);

function pointerFindings(ctx, key, value, line, wantPrefix, handoff = false) {
  if (value === 'none') return [];
  const p = parseId(value);
  if (!(p.kind === 'final' || p.kind === 'provisional') || p.prefix !== wantPrefix) {
    const rule = handoff ? 'bad-handoff' : 'bad-pointer';
    return [finding(rule, FILE, handoff ? ctx.model.state.handoff.line : line, `${key} ${value} is not none or a ${wantPrefix} ID`)];
  }
  const hit = ctx.resolve(value);
  if (!hit) return [finding('dangling-ref', FILE, line, `${key} ${value} names no existing ID`)];
  return !handoff && isTerminal(hit.type, hit.record.values.status)
    ? [finding('bad-pointer', FILE, line, `${key} ${value} is ${hit.record.values.status}`)] : [];
}

function keyFindings(ctx, spec, value, line) {
  const { key, kind } = spec;
  if (kind === 'pointer') return pointerFindings(ctx, key, value, line, spec.prefix);
  if (kind === 'date' && !isValidDate(value)) return [finding('bad-date', FILE, line, `${key} is not a valid YYYY-MM-DD date: ${value}`)];
  if (kind === 'date_or_none' && value !== 'none' && !isValidDate(value)) return [finding('bad-date', FILE, line, `${key} is not none or a valid date: ${value}`)];
  if (kind === 'int' && !/^\d+$/.test(value)) return [finding('bad-enum', FILE, line, `${key}=${value} is not an integer >= 0`)];
  if (kind === 'agent' && !validAgent(value)) return [finding('bad-agent', FILE, line, value)];
  return [];
}

/** Frontmatter: parser errors, missing and unknown keys, value checks (§5). */
export function frontmatter(ctx) {
  const fm = ctx.model.state?.frontmatter;
  if (!fm) return [];
  const errors = fm.errors.map((e) => finding(RULE_NAMES.includes(e.rule) ? e.rule : 'malformed-frontmatter', FILE, e.line, e.message));
  const missing = fm.present && fm.closed
    ? STATE_KEY_NAMES.filter((k) => !Object.hasOwn(fm.values, k)).map((k) => finding('missing-frontmatter-field', FILE, 1, k)) : [];
  const unknown = fm.entries.filter((e) => !STATE_KEY_NAMES.includes(e.key)).map((e) => finding('unknown-field', FILE, e.line, e.key));
  const values = STATE_KEYS.flatMap((spec) => {
    const entry = fm.entries.find((e) => e.key === spec.key);
    return entry ? keyFindings(ctx, spec, entry.value, entry.line) : [];
  });
  return [...errors, ...missing, ...unknown, ...values];
}

/** `## Flags` (§5): the section exists and every flagged ID exists. */
export function flags(ctx) {
  const st = ctx.model.state;
  if (!st) return [];
  if (!st.flags.present) return [finding('missing-section', FILE, 1, 'STATE.md missing ## Flags')];
  return [
    ...st.flags.errors.map((e) => finding('malformed-record', FILE, e.line, `bad flag line: ${e.message}`)),
    ...st.flags.entries.filter((e) => !ctx.resolve(e.id))
      .map((e) => finding('dangling-ref', FILE, e.line, `flag ${e.color} names no existing ID ${e.id}`)),
  ];
}

function handoffField(ctx, spec, value, line) {
  if (spec.kind === 'agent') return validAgent(value) ? [] : [finding('bad-agent', FILE, line, value)];
  if (spec.kind === 'pointer') return pointerFindings(ctx, `handoff ${spec.key}`, value, line, spec.prefix, true);
  if (spec.kind === 'enum' && !ENUMS[spec.enum].includes(value)) {
    return [finding('bad-handoff', FILE, ctx.model.state.handoff.line, `${spec.key}=${value}`)];
  }
  return [];
}

/** `## Handoff` (§5): required fields present and valid, no unknown fields. */
export function handoff(ctx) {
  const h = ctx.model.state?.handoff;
  if (!h) return [];
  if (!h.present) return [finding('missing-section', FILE, 1, 'STATE.md missing ## Handoff')];
  const errors = h.errors.map((e) => finding(RULE_NAMES.includes(e.rule) ? e.rule : 'bad-handoff', FILE, e.line, e.message));
  const missing = HANDOFF_FIELD_NAMES.filter((k) => !Object.hasOwn(h.values, k))
    .map((k) => finding('bad-handoff', FILE, h.line, `${k} missing`));
  const unknown = h.fields.filter((f) => !HANDOFF_FIELD_NAMES.includes(f.key)).map((f) => finding('unknown-field', FILE, f.line, f.key));
  const values = HANDOFF_FIELDS.flatMap((spec) => {
    const f = h.fields.find((x) => x.key === spec.key);
    return f ? handoffField(ctx, spec, f.value, f.line) : [];
  });
  return [...errors, ...missing, ...unknown, ...values];
}

/** budget-state (§19). */
export function stateBudget({ model }) {
  const bytes = model.files.get(FILE)?.bytes ?? 0;
  return bytes > BUDGETS.stateBytes
    ? [finding('budget-state', FILE, 0, `STATE.md is ${bytes} bytes (limit ${BUDGETS.stateBytes})`)] : [];
}

function skewLevel(versions) {
  const pairs = versions.flatMap((a, i) => versions.slice(i + 1).map((b) => versionSkew(a, b)));
  return pairs.includes('major') || pairs.includes('invalid') ? 'major' : pairs.includes('minor') ? 'minor' : 'none';
}

/** protocol-skew (§21): STATE protocol, vendored PROTOCOL.md marker and the tool version. */
export function protocolSkew({ model }) {
  const entry = model.state?.frontmatter.entries.find((e) => e.key === 'protocol');
  const vendored = model.protocol.present ? model.protocol.version : null;
  const noMarker = model.protocol.present && vendored === null;
  const versions = [entry?.value, vendored, PROTOCOL_VERSION].filter((v) => v !== undefined && v !== null);
  const level = skewLevel(versions);
  const detail = `STATE ${entry?.value ?? 'absent'}, vendored ${noMarker ? 'unmarked' : vendored ?? 'absent'}, tool ${PROTOCOL_VERSION}`;
  const file = entry ? FILE : PATHS.protocol;
  const line = entry ? entry.line : 1;
  const invalid = entry && !parseVersion(entry.value);
  return [
    ...(level === 'major' ? [finding('protocol-skew', file, line, `major skew: ${detail}${invalid ? ' (unparseable protocol)' : ''}`, 'error')] : []),
    ...(level === 'minor' ? [finding('protocol-skew', file, line, `minor skew: ${detail}`, 'warning')] : []),
    ...(noMarker ? [finding('protocol-skew', PATHS.protocol, 1, 'vendored PROTOCOL.md has no proma-protocol marker', 'warning')] : []),
  ];
}
