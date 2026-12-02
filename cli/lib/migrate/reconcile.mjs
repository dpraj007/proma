// Cross-record repairs so the migrated project passes `proma check`:
// duplicate and invalid IDs, dangling references, task epics, blocked/closed
// consistency. Every repair keeps the original text in a note or in
// `## Unmigrated` and is reported. All steps are pure: model in, model out.
import { ID_PATTERNS, formatId, parseId, compareIds } from '../spec.mjs';
import { makeDraft, withField, withNote, withPart, answerLines, field, withoutField, renderDraft } from './draft.mjs';
import { rep, mergeReports, verbatim, splitList, unique, idsIn } from './util.mjs';

const FILE_KEY = { epic: 'roadmap', task: 'backlog', in: 'inbox' };
const TERMINAL = { task: ['done', 'cancelled'], epic: ['closed'], in: ['resolved'] };

/** The model: record drafts per kind plus side outputs. */
export const emptyModel = () => ({
  epics: [], tasks: [], ins: [], adrs: [], archive: [], ext: [],
  unmig: { roadmap: [], backlog: [], inbox: [] }, relocate: [], log: [], report: mergeReports(),
});

/** Every draft of the model (live and archived). */
export const allDrafts = (m) => [...m.epics, ...m.tasks, ...m.ins, ...m.adrs, ...m.archive];

export const isTerminal = (d) => TERMINAL[d.type]?.includes(field(d, 'status')) ?? false;

/** Next free number of `prefix`: max over every draft ID plus one (PROTOCOL §7). */
export function mintId(m, prefix) {
  const nums = allDrafts(m).map((d) => parseId(d.id)).filter((p) => p.prefix === prefix && p.kind === 'final').map((p) => p.number);
  return formatId(prefix, Math.max(0, ...nums) + 1);
}

const addReport = (m, ...parts) => ({ ...m, report: mergeReports(m.report, ...parts) });
const mapList = (m, key, fn) => ({ ...m, [key]: m[key].map(fn) });

/** Raw v1 lines of a draft, or its v2 rendering when it came from a table row. */
const rawOf = (d) => (d.src?.raw?.length ? d.src.raw : renderDraft(d));

/** Move a draft out of the model into `## Unmigrated` of its file. */
function evict(m, d, reason) {
  const key = FILE_KEY[d.type];
  const label = `${d.src?.file ?? d.type} ${d.id} (${reason})`;
  const block = verbatim(label, rawOf(d));
  const next = key ? { ...m, unmig: { ...m.unmig, [key]: [...m.unmig[key], block] } } : m;
  return addReport(next, rep('unmigrated', `${d.src?.file ?? ''}:${d.src?.line ?? 0} ${d.id}`, reason));
}

/** Archive drafts that are not terminal return to the live lists. */
export function releaseLive(m) {
  const live = m.archive.filter((d) => !d.meta?.archived);
  const byType = (t) => live.filter((d) => d.type === t);
  return {
    ...m,
    archive: m.archive.filter((d) => d.meta?.archived),
    tasks: [...m.tasks, ...byType('task')],
    ins: [...m.ins, ...byType('in')],
    epics: [...m.epics, ...byType('epic')],
  };
}

/** Records whose ID is not a final v2 ID are kept verbatim instead (IDs are never renamed, §7). */
export function dropInvalidIds(m) {
  let out = m;
  for (const key of ['epics', 'tasks', 'ins', 'archive']) {
    const bad = out[key].filter((d) => !ID_PATTERNS[d.id.split('-')[0]]?.final.test(d.id));
    out = bad.reduce((acc, d) => evict(acc, d, `ID ${d.id} does not match the v2 ID pattern`), out);
    out = { ...out, [key]: out[key].filter((d) => !bad.includes(d)) };
  }
  return out;
}

/** A repeated ID keeps its first record (live before archive); the others stay verbatim. */
export function dedupe(m) {
  const seen = new Set();
  let out = m;
  for (const key of ['epics', 'tasks', 'ins', 'adrs', 'archive']) {
    const dups = [];
    const kept = out[key].filter((d) => {
      if (seen.has(d.id)) {
        dups.push(d);
        return false;
      }
      seen.add(d.id);
      return true;
    });
    out = { ...out, [key]: kept };
    out = dups.reduce((acc, d) => (d.type === 'adr' ? relocateAdr(acc, d) : evict(acc, d, `duplicate ID ${d.id}`)), out);
  }
  return out;
}

function relocateAdr(m, d) {
  const move = { from: d.src.file, to: `unmigrated/${d.src.file.replace(/\//g, '-')}`, reason: `duplicate ID ${d.id}` };
  return addReport({ ...m, relocate: [...m.relocate, move] }, rep('warnings', d.src.file, `duplicate ID ${d.id}; file moved to proma/${move.to}`));
}

const lowest = (list) => [...list].sort((a, b) => compareIds(a.id, b.id))[0];

/** Fallback epic for tasks without a usable one: EPIC-01, else the lowest epic, else a new placeholder. */
function ensureFallbackEpic(m, ctx) {
  const existing = m.epics.find((e) => e.id === 'EPIC-01') ?? lowest(m.epics);
  if (existing) return { m, id: existing.id };
  const id = mintId(m, 'EPIC');
  let d = makeDraft('epic', id, 'Migrated work (epic unknown)', { file: 'ROADMAP.md', line: 0 });
  d = withField(withField(d, 'status', 'open'), 'opened', ctx.lastTick);
  d = withPart(d, 'Exit criteria', ['- [ ] Assign the migrated tasks to real epics']);
  d = withNote(d, 'created by proma migrate: v1 tasks had no usable epic');
  return { m: { ...m, epics: [...m.epics, { ...d, meta: { statusV1: 'open', signoff: null } }] }, id };
}

/** Tasks (live and archived) without an existing epic get the fallback epic and one IN asks the human. */
export function fixTaskEpics(m, ctx) {
  const known = new Set(m.epics.map((e) => e.id));
  const bad = (d) => !known.has(d.meta?.epic);
  const needs = [...m.tasks, ...m.archive.filter((d) => d.type === 'task')].filter(bad);
  if (needs.length === 0) return applyEpics(m, known);
  const { m: withEpic, id: epic } = ensureFallbackEpic(m, ctx);
  const live = needs.filter((d) => m.tasks.includes(d));
  const fix = (d) => (needs.includes(d) ? withNote(withField(d, 'epic', epic), `epic unknown (v1: ${d.meta?.epicNote ?? 'missing'})`) : d);
  const fixed = { ...withEpic, tasks: withEpic.tasks.map(fix), archive: withEpic.archive.map(fix) };
  const withIn = live.length > 0 ? addEpicIn(fixed, live, epic, ctx) : fixed;
  const warn = rep('warnings', 'BACKLOG.md', `${needs.length} task(s) had no existing epic and were assigned ${epic}`);
  return addReport(applyEpics(withIn, new Set(withIn.epics.map((e) => e.id))), warn);
}

/** Tasks that already had a known epic get it as their `epic` field. */
function applyEpics(m, known) {
  const set = (d) => (known.has(d.meta?.epic) ? withField(d, 'epic', d.meta.epic) : d);
  return { ...m, tasks: m.tasks.map(set), archive: m.archive.map(set) };
}

function addEpicIn(m, tasks, epic, ctx) {
  const id = mintId(m, 'IN');
  let d = makeDraft('in', id, 'Assign epics to migrated tasks', { file: 'INBOX.md', line: 0 });
  d = withField(d, 'status', 'open');
  d = withField(d, 'gate', 'decision');
  d = withField(d, 'opened', ctx.today);
  d = withField(d, 'affects', unique([epic, ...tasks.map((t) => t.id)]).join(', '));
  d = withPart(d, 'Context', [`These tasks had no epic, or one that does not exist, in protocol 1.x. proma migrate put them under ${epic}.`]);
  d = withPart(d, 'Question', ['Which epic does each of these tasks belong to? Name the epic per task, or confirm the fallback.']);
  d = withPart(d, 'Answer', answerLines([]));
  return { ...m, ins: [...m.ins, { ...d, meta: { blockingTasks: [], hasAnswer: false } }] };
}

const idsOf = (m) => new Set(allDrafts(m).map((d) => d.id));

function cleanList(value, exists, allowed) {
  const items = value === undefined || value === 'none' ? [] : splitList(value);
  const keep = items.filter((i) => exists.has(i) && allowed(i));
  return { keep, drop: items.filter((i) => !keep.includes(i)) };
}

const asList = (ids) => (ids.length ? ids.join(', ') : 'none');

/** Move references to unknown records (and self or EPIC blockers) from fields to notes. */
export function cleanRefs(m) {
  const exists = idsOf(m);
  const taskOrIn = new Set(allDrafts(m).filter((d) => d.type === 'task' || d.type === 'in').map((d) => d.id));
  const fix = (d) => {
    let out = d;
    if (d.type === 'task') {
      const r = cleanList(field(d, 'blocked_by'), taskOrIn, (i) => i !== d.id);
      out = r.drop.length ? withNote(withField(d, 'blocked_by', asList(r.keep)), `v1 blocked_by (no such record): ${r.drop.join(', ')}`) : d;
    } else if (d.type === 'in' || d.type === 'adr') {
      const r = cleanList(field(d, 'affects'), exists, () => true);
      out = r.drop.length ? withNote(withField(d, 'affects', asList(r.keep)), `v1 affects (no such record): ${r.drop.join(', ')}`) : d;
    }
    return out;
  };
  return { ...m, tasks: m.tasks.map(fix), ins: m.ins.map(fix), adrs: m.adrs.map(fix), archive: m.archive.map(fix) };
}

/** An open IN that blocks a live, non-terminal task is added to that task's blocked_by. */
export function applyBlocking(m) {
  const open = m.ins.filter((i) => field(i, 'status') === 'open');
  const add = new Map();
  for (const i of open) for (const t of i.meta?.blockingTasks ?? []) add.set(t, [...(add.get(t) ?? []), i.id]);
  const fix = (d) => {
    const extra = (add.get(d.id) ?? []).filter((i) => !isTerminal(d));
    if (extra.length === 0) return d;
    const cur = field(d, 'blocked_by') === 'none' ? [] : splitList(field(d, 'blocked_by'));
    return withField(d, 'blocked_by', asList(unique([...cur, ...extra])));
  };
  return mapList(m, 'tasks', fix);
}

/** Dates (opened, closed), blocked status and the stale flag of live tasks. */
export function settleTasks(m, ctx) {
  const blockers = new Set([...m.tasks, ...m.ins].map((d) => d.id));
  const results = m.tasks.map((d) => settleTask(d, ctx, blockers));
  const warnings = results.flatMap((r) => (r.warn ? [rep('warnings', `${r.draft.src.file}:${r.draft.src.line} ${r.draft.id}`, r.warn)] : []));
  const archive = m.archive.map((d) => (d.type === 'task' && d.meta?.v1 ? settleTask(d, ctx, blockers).draft : d));
  return addReport({ ...m, tasks: results.map((r) => r.draft), archive }, ...warnings);
}

/** blocked without blockers: take IDs from the v1 status text, else fall back to open. */
function unblockOrFind(d, blockers) {
  const found = idsIn(d.meta.statusText).filter((id) => blockers.has(id) && id !== d.id);
  if (found.length > 0) return { draft: withField(d, 'blocked_by', found.join(', ')), warn: null };
  const draft = withNote(withField(d, 'status', 'open'), 'v1 status blocked, but no blocking record is named');
  return { draft, warn: 'blocked without a blocker, set to open' };
}

function settleTask(d, ctx, blockers) {
  let out = withField(d, 'opened', d.meta.opened ?? ctx.firstMention(d.id) ?? ctx.lastTick);
  let warn = null;
  if (field(out, 'status') === 'blocked' && field(out, 'blocked_by') === 'none') {
    ({ draft: out, warn } = unblockOrFind(out, blockers));
  }
  if (isTerminal(out)) out = withField(out, 'closed', d.meta.closed ?? ctx.lastMention(d.id) ?? ctx.lastTick);
  else if (d.meta.closed) out = withNote(withoutField(out, 'closed'), `v1 completed: ${d.meta.closed}`);
  if (d.meta.stale) {
    out = field(out, 'status') === 'in_progress' ? withField(out, 'flag', 'yellow') : withNote(out, 'v1 stale: true');
  }
  return { draft: out, warn };
}
