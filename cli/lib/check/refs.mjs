// Reference rules: blocked_by grammar and targets, dangling references,
// epic closure (signoff, open tasks) and status transitions (§4, §6, §7, §11).
import { TRANSITIONS, ENUMS, TYPE_INFO, isTerminal, parseId } from '../spec.mjs';
import { allRecords } from '../project.mjs';
import { finding } from './finding.mjs';
import { fieldLine, splitList } from './context.mjs';

const ofType = (entries, type) => entries.filter((e) => e.type === type);
const isRef = (p) => p.kind === 'final' || p.kind === 'provisional';

function blockedTokens(entry, ctx) {
  const { record, file } = entry;
  const line = fieldLine(record, 'blocked_by');
  const tokens = splitList(record.values.blocked_by);
  const parsed = tokens.map((token) => ({ token, p: parseId(token) }));
  const bad = parsed.filter(({ token, p }) => !(isRef(p) && ['TASK', 'IN'].includes(p.prefix) && token !== record.id) && p.prefix !== 'EPIC');
  const epics = parsed.filter(({ p }) => p.prefix === 'EPIC');
  const dangling = parsed.filter(({ token, p }) => isRef(p) && ['TASK', 'IN'].includes(p.prefix) && token !== record.id && !ctx.resolve(token));
  return [
    ...(bad.length ? [finding('bad-blocked-by', file, line, `blocked_by "${record.values.blocked_by}" is not none or a TASK/IN list`)] : []),
    ...epics.map(({ token }) => finding('epic-in-blocked-by', file, line, `${token} is an epic; point at its signoff IN or a gate task`)),
    ...dangling.map(({ token }) => finding('dangling-blocked-by', file, line, `blocked_by names missing ID ${token}`)),
  ];
}

/** bad-blocked-by, epic-in-blocked-by, dangling-blocked-by. */
export function blockedBy(ctx) {
  return ofType(ctx.schemaEntries, 'task')
    .filter((e) => e.record.values.blocked_by !== undefined && e.record.values.blocked_by !== 'none')
    .flatMap((e) => blockedTokens(e, ctx));
}

function refFinding(entry, key, token, ctx, wantPrefix) {
  const hit = ctx.resolve(token);
  const ok = hit && (!wantPrefix || hit.prefix === wantPrefix);
  return ok ? [] : [finding('dangling-ref', entry.file, fieldLine(entry.record, key), `${key} ${token} names no existing ${wantPrefix ?? 'ID'}`)];
}

function refsOf(entry, ctx) {
  const v = entry.record.values;
  const list = (key) => (v[key] === undefined || v[key] === 'none' ? [] : splitList(v[key]).flatMap((t) => refFinding(entry, key, t, ctx)));
  const one = (key, prefix) => (v[key] === undefined ? [] : refFinding(entry, key, v[key], ctx, prefix));
  if (entry.type === 'task') return one('epic', 'EPIC');
  if (entry.type === 'in') return list('affects');
  if (entry.type === 'adr') return [...list('affects'), ...one('superseded_by', 'ADR')];
  return [];
}

/** dangling-ref for epic, affects, superseded_by (signoff is handled with the epic rules). */
export function danglingRefs(ctx) {
  return ctx.schemaEntries.flatMap((e) => refsOf(e, ctx));
}

function signoffFindings(epic, ctx) {
  const { record, file } = epic;
  const sig = record.values.signoff;
  const line = fieldLine(record, 'signoff');
  if (sig === undefined || sig === 'none') return [finding('epic-signoff-missing', file, record.line, `${record.id} has no signoff IN`)];
  const hit = ctx.resolve(sig);
  if (!hit) return [finding('dangling-ref', file, line, `signoff ${sig} names no existing IN`)];
  const valid = hit.prefix === 'IN' && hit.record.values.gate === 'signoff';
  return valid ? [] : [finding('epic-signoff-missing', file, record.line, `${record.id}: ${sig} is not a signoff IN`)];
}

function openTaskFindings(epic, ctx) {
  return ofType(ctx.schemaEntries, 'task')
    .filter((t) => t.prefix === 'TASK' && t.record.values.epic === epic.id && !isTerminal('task', t.record.values.status))
    .map((t) => finding('epic-open-tasks', epic.file, epic.record.line, `${epic.id} / ${t.id}`));
}

/** epic-signoff-missing and epic-open-tasks for epics that are pending_closure or closed (§11). */
export function epicClosure(ctx) {
  const epics = ofType(ctx.schemaEntries, 'epic')
    .filter((e) => ['pending_closure', 'closed'].includes(e.record.values.status));
  return epics.flatMap((e) => [...signoffFindings(e, ctx), ...openTaskFindings(e, ctx)]);
}

function reachable(type, from, to) {
  const graph = TRANSITIONS[type] ?? {};
  const seen = new Set([from]);
  const queue = [from];
  for (let i = 0; i < queue.length; i += 1) {
    for (const next of graph[queue[i]] ?? []) {
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return seen.has(to);
}

function prevStatuses(prev) {
  const map = new Map();
  for (const e of allRecords(prev)) {
    if (e.live || !map.has(e.id)) map.set(e.id, e);
  }
  return map;
}

/**
 * illegal-transition (§6) against a previous snapshot. A status change is legal when the
 * new status is reachable through legal steps, so several steps between two snapshots
 * (open to in_progress to done in one commit) are accepted; reopening is not.
 */
export function transitions(ctx) {
  if (!ctx.prev) return [];
  const before = prevStatuses(ctx.prev);
  return ctx.schemaEntries.flatMap((e) => {
    const old = before.get(e.id);
    const from = old?.record.values.status;
    const to = e.record.values.status;
    const known = (s) => ENUMS[TYPE_INFO[e.type].statusEnum].includes(s);
    if (!old || old.type !== e.type || !known(from) || !known(to) || reachable(e.type, from, to)) return [];
    return [finding('illegal-transition', e.file, e.record.line, `${e.id} ${from} -> ${to}`)];
  });
}
