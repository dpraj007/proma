// Daily tick (PROTOCOL §9) as a planner: planTick reads a loaded project model
// and returns the full set of file changes. It never writes and never runs git;
// the `tick` command writes the changes through fsx.writeAll.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, parse, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addDays, daysBetween, isValidDate, monthOf } from './clock.mjs';
import { PromaError } from './errors.mjs';
import { parseFrontmatter, updateFrontmatter } from './frontmatter.mjs';
import { assertWritable } from './guard.mjs';
import { appendLogLines, newestMentionDate } from './log.mjs';
import { renderViews } from './render.mjs';
import {
  appendRecord, emptyDoc, hasAnswer, parseRecords, recordText, removeField, removeRecord, serialize, setField,
} from './records.mjs';
import {
  ENUMS, PATHS, STATE_KEYS, THRESHOLDS, compareIds, isTerminal, parseId, parseLogLine,
} from './spec.mjs';
import { parseState, setFlags, setHandoff } from './state.mjs';
import { cleanLine, newText, serializeText } from './text.mjs';

const SPEC_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'spec');
const DEFAULT_AGENT = 'proma-cli/unknown';
const RECORD_FILES = [['roadmap', PATHS.roadmap, 'epic'], ['backlog', PATHS.backlog, 'task'], ['inbox', PATHS.inbox, 'in']];
/** Files the tick cannot work without: if one exists but cannot be read, the tick stops. */
const NEEDED = [PATHS.state, PATHS.roadmap, PATHS.backlog, PATHS.inbox, PATHS.log];
/** Longest task title printed in the summary (record text is untrusted terminal output). */
const TITLE_MAX = 80;
const ev = (subject, event, text) => ({ subject, event, text });
const names = (records) => records.map((r) => r.id);
const splitList = (value) => (value ?? 'none').split(',').map((s) => s.trim()).filter((s) => s && s !== 'none');
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Walk up from `start` to the directory that holds `proma/`; null if there is none. */
export function findRoot(start) {
  const isProject = (dir) => existsSync(join(dir, PATHS.dir)) && statSync(join(dir, PATHS.dir)).isDirectory();
  for (let dir = resolve(start); ; dir = dirname(dir)) {
    if (isProject(dir)) return dir;
    if (dir === parse(dir).root) return null;
  }
}

/** A needed file that exists but cannot be read must stop the tick: recreating it would overwrite it. */
function refuseUnreadable(model) {
  const bad = model.unreadable.filter((u) => NEEDED.includes(u.path));
  if (bad.length === 0) return;
  const list = bad.map((u) => `${u.path} (${u.message})`).join('; ');
  throw new PromaError('E_UNREADABLE', `cannot read ${list}. Fix or remove it first; nothing was changed.`);
}

/** True when `last_tick` is missing, invalid or before `today` (§9). */
export function isDue(model, today) {
  const last = model.state?.frontmatter.values.last_tick;
  return !isValidDate(last) || last < today;
}

// ---- record-document helpers (pure) ---------------------------------------
const editAll = (doc, fn) => doc.records.reduce((d, _, i) => fn(d.records[i], d, i), doc);
const patch = (doc, rec, changes) => Object.entries(changes).reduce(
  (d, [key, value]) => (value === null ? removeField(d, rec, key) : setField(d, rec, key, value)), doc);
const applyPlans = (doc, plans) => editAll(doc, (rec, d, i) => (plans[i] ? patch(d, rec, plans[i]) : d));
const withDocs = (ctx, docs, events = []) => ({ ...ctx, docs: { ...ctx.docs, ...docs }, events: [...ctx.events, ...events] });
const touched = (plans, doc) => doc.records.filter((_, i) => plans[i]);

function statusIndex(ctx) {
  const all = [...ctx.docs.roadmap.records, ...ctx.docs.backlog.records, ...ctx.docs.inbox.records,
    ...[...ctx.archive.values()].flatMap((d) => d.records)];
  return new Map(all.map((r) => [r.id, r.values.status]));
}

// ---- bootstrap: missing files from templates (§9 step 7) -------------------
function readSpec(specDir, ...parts) {
  try {
    return readFileSync(join(specDir, ...parts), 'utf8').replace(/\r\n/g, '\n');
  } catch {
    return null;
  }
}

function templateFor(path, specDir, fill) {
  if (path === PATHS.protocol) return readSpec(specDir, 'PROTOCOL.md');
  const name = { [PATHS.state]: 'STATE.md', [PATHS.extensions]: 'EXTENSIONS.md', [PATHS.log]: 'LOG.md',
    [PATHS.roadmap]: 'ROADMAP.md', [PATHS.backlog]: 'BACKLOG.md', [PATHS.inbox]: 'INBOX.md' }[path];
  const text = name ? readSpec(specDir, 'templates', name) : null;
  if (text === null) return null;
  const filled = fill(text);
  if (path === PATHS.log) return `${filled.split('\n').filter((l) => !l.startsWith('- ')).join('\n').trimEnd()}\n\n`;
  if (RECORD_FILES.some(([, p]) => p === path)) return `${parseRecords(filled).preamble.trimEnd()}\n`;
  return filled;
}

function bootstrap(model, today, { agent, setAgent }, specDir) {
  const project = model.state?.frontmatter.values.project ?? basename(model.root);
  const fill = (t) => t.replaceAll('{{PROJECT_NAME}}', project).replaceAll('{{PROJECT_DESC}}', 'none')
    .replaceAll('{{DATE}}', today).replaceAll('{{AGENT}}', agent);
  const unreadable = new Map(model.unreadable.map((u) => [u.path, u.message]));
  const missing = model.missing.filter((m) => m.role === 'core' && m.path !== PATHS.agents && !unreadable.has(m.path)).map((m) => m.path);
  const made = new Map(missing.map((p) => [p, templateFor(p, specDir, fill)]).filter(([, t]) => t !== null));
  const text = (path) => (model.files.get(path)?.text ?? made.get(path) ?? '');
  const docOf = (path) => (model.files.has(path) || made.has(path) ? parseRecords(text(path)) : emptyDoc());
  const events = [...made.keys()].map((p) => ev('-', 'healed', `recreated ${p} from its template`));
  const extra = new Map([...made].filter(([p]) => !RECORD_FILES.some(([, rp]) => rp === p) && p !== PATHS.state && p !== PATHS.log));
  const docs = Object.fromEntries(RECORD_FILES.map(([key, path]) => [key, docOf(path)]));
  const stateText = model.files.has(PATHS.state) ? text(PATHS.state)
    : setHandoff(text(PATHS.state), { next: 'run proma check and review the recreated files' });
  const archive = new Map(model.archive.map((a) => [a.file, a.doc]));
  const notes = [...unreadable].filter(([path]) => !NEEDED.includes(path)).map(([path, why]) => `${path} is unreadable (${why}); left alone, not recreated`);
  return { model, today, agent, setAgent, unreadable, docs, archive, extra, stateText, logText: text(PATHS.log), events, flags: [], notes, moved: [] };
}

// ---- steps 1-3: answers, clean references, resolve --------------------------
function applyAnswers(ctx) {
  const plans = ctx.docs.inbox.records.map((r) => (r.values.status === 'open' && hasAnswer(r)
    ? { status: 'answered', answered: ctx.today } : null));
  const events = names(touched(plans, ctx.docs.inbox)).map((id) => ev(id, 'answered', 'answer found in INBOX, status set to answered'));
  return withDocs(ctx, { inbox: applyPlans(ctx.docs.inbox, plans) }, events);
}

function cleanReferences(ctx) {
  const status = statusIndex(ctx);
  const cleared = (id) => {
    const { type } = parseId(id);
    const s = status.get(id);
    return (type === 'task' && isTerminal('task', s)) || (type === 'in' && (s === 'answered' || s === 'resolved'));
  };
  const plans = ctx.docs.backlog.records.map((r) => {
    const list = splitList(r.values.blocked_by);
    const kept = list.filter((id) => !cleared(id));
    if (kept.length === list.length) return null;
    const reopen = kept.length === 0 && r.values.status === 'blocked';
    return { blocked_by: kept.length ? kept.join(', ') : 'none', ...(reopen ? { status: 'open' } : {}) };
  });
  const events = ctx.docs.backlog.records.flatMap((r, i) => (plans[i]?.status
    ? [ev(r.id, 'unblocked', 'all blockers cleared, status set to open')] : []));
  return withDocs(ctx, { backlog: applyPlans(ctx.docs.backlog, plans) }, events);
}

function resolveAnswered(ctx) {
  const before = new Set(ctx.model.inbox ? ctx.model.inbox.records.filter((r) => r.values.status === 'answered').map((r) => r.id) : []);
  const plans = ctx.docs.inbox.records.map((r) => (before.has(r.id) && r.values.status === 'answered'
    ? { status: 'resolved', closed: ctx.today } : null));
  const events = names(touched(plans, ctx.docs.inbox)).map((id) => ev(id, 'resolved', 'answer applied, item resolved'));
  return withDocs(ctx, { inbox: applyPlans(ctx.docs.inbox, plans) }, events);
}

// ---- step 4: archive ---------------------------------------------------------
const archivedTexts = (archive) => new Map([...archive.values()].flatMap((d) => d.records.map((r) => [r.id, recordText(d, r)])));

function dueRecords(ctx) {
  const cutoff = addDays(ctx.today, -THRESHOLDS.archiveAfterDays);
  return RECORD_FILES.flatMap(([key, , type]) => ctx.docs[key].records
    .filter((r) => isTerminal(type, r.values.status) && isValidDate(r.values.closed) && r.values.closed <= cutoff)
    .map((rec) => ({ key, rec, closed: rec.values.closed, text: recordText(ctx.docs[key], rec) })));
}

/** Append one record to its month file; a malformed record is reported, never thrown. */
function addToArchive(acc, m) {
  const path = `${PATHS.archive}/${monthOf(m.closed)}.md`;
  const doc = acc.map.get(path) ?? parseRecords(`# Archive — ${monthOf(m.closed)}
`);
  try {
    return { ...acc, map: new Map(acc.map).set(path, appendRecord(doc, m.text)), ok: [...acc.ok, m] };
  } catch (err) {
    if (!(err instanceof PromaError) || err.code !== 'E_BAD_RECORD') throw err;
    const why = err.details.errors?.[0]?.message ?? 'bad record';
    return { ...acc, bad: [...acc.bad, `${m.rec.id} is terminal but malformed (${why}); left in place, fix it by hand`] };
  }
}

function archiveTerminal(ctx) {
  const stored = archivedTexts(ctx.archive);
  const due = dueRecords(ctx);
  const repeated = (m) => due.filter((x) => x.rec.id === m.rec.id).length > 1;
  // An identical copy already in archive/ means an earlier tick stopped half way: drop only the live copy.
  const settled = (m) => !repeated(m) && stored.get(m.rec.id) === m.text;
  const clash = (m) => repeated(m) || (stored.has(m.rec.id) && !settled(m));
  const order = (a, b) => byText(a.closed, b.closed) || compareIds(a.rec.id, b.rec.id);
  const moves = due.filter((m) => !clash(m)).sort(order);
  const done = moves.reduce((acc, m) => (settled(m) ? { ...acc, ok: [...acc.ok, m] } : addToArchive(acc, m)),
    { map: ctx.archive, ok: [], bad: [] });
  const docs = Object.fromEntries(RECORD_FILES.map(([key]) => [key, done.ok.filter((m) => m.key === key)
    .map((m) => m.rec).sort((a, b) => b.line - a.line).reduce((d, r) => removeRecord(d, r), ctx.docs[key])]));
  const notes = [...due.filter(clash).map((m) => `${m.rec.id} is terminal but already in archive/; left in place (duplicate ID)`), ...done.bad];
  return { ...withDocs(ctx, docs), archive: done.map, moved: done.ok.map((m) => m.rec.id), notes: [...ctx.notes, ...notes] };
}

// ---- steps 5-6: flags -------------------------------------------------------
function flagPlans(doc, decide) {
  const results = doc.records.map((r) => decide(r));
  const plans = results.map((res, i) => {
    const cur = doc.records[i].values.flag;
    if (res.skip) return null;
    if (res.color) return cur === res.color ? null : { flag: res.color };
    return cur === undefined ? null : { flag: null };
  });
  return { plans, flags: results.flatMap((res, i) => (res.color ? [{ color: res.color, id: doc.records[i].id, reason: res.reason }] : [])) };
}

function flagInbox(ctx) {
  const { plans, flags } = flagPlans(ctx.docs.inbox, (r) => {
    if (r.values.status !== 'open') return {};
    const age = daysBetween(r.values.opened, ctx.today);
    if (Number.isNaN(age)) return { skip: true };
    const color = age >= THRESHOLDS.inboxRedDays ? 'red' : age >= THRESHOLDS.inboxYellowDays ? 'yellow' : null;
    return { color, reason: `unanswered ${age}d` };
  });
  return { ...withDocs(ctx, { inbox: applyPlans(ctx.docs.inbox, plans) }), flags: [...ctx.flags, ...flags] };
}

function flagTasks(ctx) {
  const { plans, flags } = flagPlans(ctx.docs.backlog, (r) => {
    if (r.values.status !== 'in_progress') return {};
    const since = newestMentionDate(ctx.model.log, r.id) ?? r.values.opened;
    const age = daysBetween(since, ctx.today);
    if (Number.isNaN(age)) return { skip: true };
    return age >= THRESHOLDS.staleTaskDays ? { color: 'yellow', reason: `in_progress, no activity for ${age}d` } : {};
  });
  return { ...withDocs(ctx, { backlog: applyPlans(ctx.docs.backlog, plans) }), flags: [...ctx.flags, ...flags] };
}

// ---- step 7: self-heal ------------------------------------------------------
function healBlocked(ctx) {
  const plans = ctx.docs.backlog.records.map((r) => (r.values.status === 'blocked' && (r.values.blocked_by ?? 'none') === 'none'
    ? { status: 'open' } : null));
  const events = names(touched(plans, ctx.docs.backlog)).map((id) => ev(id, 'healed', 'status blocked with blocked_by none, set to open'));
  return withDocs(ctx, { backlog: applyPlans(ctx.docs.backlog, plans) }, events);
}

function pointerFixes(ctx, values) {
  const status = statusIndex(ctx);
  const firstOpen = ctx.docs.roadmap.records.find((r) => r.values.status === 'open')?.id ?? 'none';
  const task = values.current_task;
  const epic = values.current_epic;
  const taskBad = task !== 'none' && (!status.has(task) || isTerminal('task', status.get(task)));
  const epicBad = epic !== 'none' && (!status.has(epic) || status.get(epic) === 'closed');
  return [
    ...(taskBad ? [{ changes: { current_task: 'none', task_started: 'none' }, why: `current_task ${task} is missing or terminal, set to none` }] : []),
    ...(epicBad ? [{ changes: { current_epic: firstOpen }, why: `current_epic ${epic} is missing or closed, set to ${firstOpen}` }] : []),
  ];
}

function healState(ctx) {
  const fm = parseFrontmatter(ctx.stateText);
  if (!fm.present || !fm.closed) {
    throw new PromaError('E_STATE', 'proma/STATE.md has no valid frontmatter; repair it by hand (see proma check)');
  }
  const absent = STATE_KEYS.filter((k) => !Object.hasOwn(fm.values, k.key));
  const firstOpen = ctx.docs.roadmap.records.find((r) => r.values.status === 'open')?.id ?? 'none';
  const neutral = Object.fromEntries(absent.map((k) => [k.key, k.key === 'current_epic' ? firstOpen : k.neutral]));
  const fixes = pointerFixes(ctx, { ...fm.values, ...neutral });
  const changes = Object.assign({}, neutral, ...fixes.map((f) => f.changes));
  const events = [...absent.map((k) => ev('-', 'healed', `STATE key ${k.key} was missing, set to ${neutral[k.key]}`)),
    ...fixes.map((f) => ev('-', 'healed', f.why))];
  return { ...ctx, stateText: updateFrontmatter(ctx.stateText, changes), events: [...ctx.events, ...events] };
}

function reportDuplicates(ctx) {
  const all = [...Object.values(ctx.docs), ...ctx.model.adrs.map((a) => a.doc), ...ctx.archive.values()].flatMap((d) => names(d.records));
  const dups = [...new Set(all.filter((id, i) => all.indexOf(id) !== i))].sort(compareIds);
  const note = dups.length ? [`duplicate IDs ${dups.join(', ')}: not renumbered; file an IN (decision) for the human`] : [];
  return { ...ctx, notes: [...ctx.notes, ...note] };
}

// ---- steps 9-10: STATE, LOG, views -------------------------------------------
function parseLogText(text) {
  const lines = text.split('\n').flatMap((t, i) => (t.startsWith('- ') ? [{ line: i + 1, text: t, parsed: parseLogLine(t) }] : []));
  return { present: true, lines };
}

function pickNext(ctx) {
  const epic = parseFrontmatter(ctx.stateText).values.current_epic;
  const rank = (r) => ENUMS.priority.indexOf(r.values.priority) + (ENUMS.priority.includes(r.values.priority) ? 0 : ENUMS.priority.length);
  const open = ctx.docs.backlog.records.filter((r) => r.values.status === 'open' && (r.values.blocked_by ?? 'none') === 'none');
  open.sort((a, b) => rank(a) - rank(b) || (a.values.epic === epic ? 0 : 1) - (b.values.epic === epic ? 0 : 1) || compareIds(a.id, b.id));
  return open[0] ?? null;
}

function finish(ctx) {
  const healed = ctx.events.filter((e) => e.event === 'healed').length;
  const counts = { archived: ctx.moved.length, flagged: ctx.flags.length, healed };
  const base = parseFrontmatter(ctx.stateText).values;
  const ticks = Number.parseInt(base.tick_count, 10);
  const stateText = updateFrontmatter(setFlags(ctx.stateText, ctx.flags), {
    last_tick: ctx.today,
    tick_count: Number.isInteger(ticks) && ticks >= 0 ? ticks + 1 : 1,
    ...(ctx.setAgent ? { last_agent: ctx.agent } : {}),
  });
  const tick = ev('-', 'tick', `archived ${counts.archived}, flagged ${counts.flagged}, healed ${counts.healed}`);
  const entries = [...ctx.events, tick].map((e) => ({ date: ctx.today, agent: ctx.agent, ...e }));
  return { ...ctx, counts, stateText, logText: appendLogLines(ctx.logText, entries) };
}

function renderFinal(ctx) {
  const archive = [...ctx.archive].sort(([a], [b]) => byText(a, b)).map(([file, doc]) => ({ file, doc }));
  return renderViews({ ...ctx.model, ...ctx.docs, archive, state: { file: PATHS.state, ...parseState(ctx.stateText) }, log: parseLogText(ctx.logText) });
}

function collectChanges(ctx, views) {
  const files = ctx.model.files;
  const texts = [
    [PATHS.state, ctx.stateText], [PATHS.log, ctx.logText], [PATHS.todo, views.todo], [PATHS.progress, views.progress],
    ...RECORD_FILES.map(([key, path]) => [path, serialize(ctx.docs[key])]),
    ...[...ctx.archive].map(([path, doc]) => [path, serialize(doc)]),
    ...ctx.extra,
  ];
  return texts.flatMap(([path, text]) => {
    if (ctx.unreadable.has(path)) return [];
    const old = files.get(path);
    if (old ? old.text === text : text === '') return [];
    return [{ path, content: serializeText(old ? { ...old, text } : newText(text)) }];
  }).sort((a, b) => byText(a.path, b.path));
}

function summarize(ctx) {
  const list = (label, items) => (items.length ? [`${label}: ${items.join(', ')}`] : []);
  const tagged = (color) => ctx.flags.filter((f) => f.color === color).map((f) => f.id);
  const next = pickNext(ctx);
  const named = (event) => ctx.events.filter((e) => e.event === event).map((e) => e.subject);
  const healed = ctx.events.filter((e) => e.event === 'healed').map((e) => e.text);
  return [
    `Tick ${ctx.today}: archived ${ctx.counts.archived}, flagged ${ctx.counts.flagged}, healed ${ctx.counts.healed}.`,
    ...list('archived', ctx.moved), ...list('answered (apply them, PROTOCOL §10)', named('answered')),
    ...list('resolved', named('resolved')), ...list('unblocked', named('unblocked')),
    ...list('red', tagged('red')), ...list('yellow', tagged('yellow')), ...list('healed', healed),
    ...ctx.notes.map((n) => `warning: ${n}`),
    `next task: ${next ? `${next.id} (${next.values.priority}) ${cleanLine(next.title, TITLE_MAX)}` : 'none pickable'}`,
  ].map((line) => cleanLine(line)).join('\n');
}

/**
 * Plan the tick (§9). Pure: reads only the model (and the spec templates when a
 * file must be recreated). Returns { due, changes: [{ path, content }], summary, counts }.
 * `due` is false, and nothing changes, when last_tick is today or later unless `force`.
 * @param {object} model loadProject() result
 * @param {string} today YYYY-MM-DD
 * @param {{ force?: boolean, agent?: string, logAgent?: string, specDir?: string }} [opts]
 *   `agent` (from --agent or PROMA_AGENT) is written to `last_agent` and the LOG lines; without it
 *   `last_agent` is kept and LOG lines use `logAgent`.
 */
export function planTick(model, today, { force = false, agent, logAgent = DEFAULT_AGENT, specDir = SPEC_DIR } = {}) {
  const due = isDue(model, today);
  if (!due && !force) {
    const last = model.state?.frontmatter.values.last_tick;
    return { due: false, changes: [], summary: `tick not due (last_tick ${last}, today ${today})`, counts: null };
  }
  assertWritable(model);
  refuseUnreadable(model);
  const steps = [applyAnswers, cleanReferences, resolveAnswered, archiveTerminal, flagInbox, flagTasks, healBlocked, healState, reportDuplicates, finish];
  const who = { agent: agent ?? logAgent, setAgent: agent !== undefined };
  const ctx = steps.reduce((c, step) => step(c), bootstrap(model, today, who, specDir));
  return { due, changes: collectChanges(ctx, renderFinal(ctx)), summary: summarize(ctx), counts: ctx.counts };
}
