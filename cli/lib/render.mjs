// Derived views (PROTOCOL §13): TODO.md and PROGRESS.md as a pure function of
// the record files. Ages are measured against STATE `last_tick`, never today.
import { VIEW_HEADER, THRESHOLDS, ENUMS, PREFIX_TO_TYPE, parseId, compareIds } from './spec.mjs';
import { daysBetween, isValidDate } from './clock.mjs';
import { criteria } from './records.mjs';
import { allRecords } from './project.mjs';

const NONE = '_none_';
const FLAG_ICON = { yellow: '🟡', red: '🔴' };
const FLAG_RANK = { red: 0, yellow: 1 };
const TASK_QUEUE = ['in_progress', 'open', 'blocked'];
const INBOX_QUEUE = ['open', 'answered'];

const cell = (value) => (value === undefined || value === 'none' ? '' : value);
const escapeTitle = (title) => title.replaceAll('|', '\\|');
const rankOf = (list, value) => (list.includes(value) ? list.indexOf(value) : list.length);

function table(headers, rows) {
  if (rows.length === 0) return [NONE];
  const line = (cells) => `| ${cells.join(' | ')} |`;
  return [line(headers), `|${headers.map(() => '---').join('|')}|`, ...rows.map(line)];
}

/** Keep the last record per id (a duplicate id is an error elsewhere; here the later one wins). */
function dedupe(entries) {
  const last = new Map();
  for (const e of entries) last.set(e.record.id, e);
  return entries.filter((e) => last.get(e.record.id) === e);
}

/** Records with a valid ID of `prefix`, held by the file that role belongs to (stray records are skipped). */
function ofKind(model, prefix, live) {
  return allRecords(model).filter((e) => {
    const p = parseId(e.id);
    return p.prefix === prefix && (p.kind === 'final' || p.kind === 'provisional')
      && e.type === PREFIX_TO_TYPE[prefix] && e.live === live;
  });
}

const live = (model, prefix) => dedupe(ofKind(model, prefix, true));
const header = (kind, project, asOf) => [VIEW_HEADER, `# ${kind} — ${project}`, `As of ${asOf} (last tick).`, ''];

function context(model) {
  const values = model.state ? model.state.frontmatter.values : {};
  const asOf = isValidDate(values.last_tick) ? values.last_tick : 'unknown';
  return { asOf, project: values.project ?? 'unknown' };
}

function ageOf(opened, asOf) {
  const days = daysBetween(opened, asOf);
  return Number.isNaN(days) ? '' : `${Math.max(0, days)}d`;
}

function agentQueue(model) {
  const tasks = live(model, 'TASK').filter((e) => TASK_QUEUE.includes(e.record.values.status));
  const priorities = ENUMS.priority;
  tasks.sort((a, b) => rankOf(TASK_QUEUE, a.record.values.status) - rankOf(TASK_QUEUE, b.record.values.status)
    || rankOf(priorities, a.record.values.priority) - rankOf(priorities, b.record.values.priority)
    || compareIds(a.id, b.id));
  return table(['ID', 'Title', 'Priority', 'Status', 'Epic', 'Blocked by', 'Flag'], tasks.map(({ record: r }) => [
    r.id, escapeTitle(r.title), cell(r.values.priority), r.values.status, cell(r.values.epic),
    cell(r.values.blocked_by), FLAG_ICON[r.values.flag] ?? '',
  ]));
}

function humanQueue(model, asOf) {
  const items = live(model, 'IN').filter((e) => INBOX_QUEUE.includes(e.record.values.status));
  const key = (e) => ({
    status: rankOf(INBOX_QUEUE, e.record.values.status),
    flag: Object.hasOwn(FLAG_RANK, e.record.values.flag) ? FLAG_RANK[e.record.values.flag] : 2,
    opened: e.record.values.opened ?? '9999-99-99',
  });
  items.sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    return ka.status - kb.status || ka.flag - kb.flag || (ka.opened < kb.opened ? -1 : ka.opened > kb.opened ? 1 : 0)
      || compareIds(a.id, b.id);
  });
  return table(['ID', 'Title', 'Gate', 'Status', 'Age', 'Flag', 'Affects'], items.map(({ record: r }) => [
    r.id, escapeTitle(r.title), cell(r.values.gate), r.values.status, ageOf(r.values.opened, asOf),
    FLAG_ICON[r.values.flag] ?? '', cell(r.values.affects),
  ]));
}

/** Render TODO.md text (LF, trailing newline). */
export function renderTodo(model) {
  const { asOf, project } = context(model);
  return [
    ...header('TODO', project, asOf),
    '## Agent queue', ...agentQueue(model), '',
    '## Human queue', ...humanQueue(model, asOf), '',
  ].join('\n');
}

function epicRows(model, allTasks) {
  return (model.roadmap ? dedupe(ofKind(model, 'EPIC', true)) : []).map(({ record: r }) => {
    const mine = allTasks.filter((t) => t.record.values.epic === r.id && t.record.values.status !== 'cancelled');
    const done = mine.filter((t) => t.record.values.status === 'done').length;
    const { checked, total } = criteria(r);
    return [r.id, escapeTitle(r.title), cell(r.values.status), `${done}/${mine.length}`, `${checked}/${total}`];
  });
}

function countLine(label, statuses, entries) {
  const parts = statuses.map((s) => `${s} ${entries.filter((e) => e.record.values.status === s).length}`);
  return `- ${label}: ${parts.join(', ')}`;
}

function recentActivity(model) {
  const lines = model.log.lines.slice(-THRESHOLDS.recentLogLines).map((l) => l.text).reverse();
  return lines.length ? lines : [NONE];
}

/** Render PROGRESS.md text (LF, trailing newline). */
export function renderProgress(model) {
  const { asOf, project } = context(model);
  const tasks = live(model, 'TASK');
  const archived = dedupe(ofKind(model, 'TASK', false));
  const everyTask = dedupe([...archived, ...tasks]);
  const decisions = dedupe(model.adrs.flatMap((a) => a.doc.records.map((r) => ({ record: r, id: r.id, live: true }))));
  return [
    ...header('PROGRESS', project, asOf),
    '## Epics', ...table(['Epic', 'Title', 'Status', 'Tasks done', 'Criteria'], epicRows(model, everyTask)), '',
    '## Counts',
    countLine('tasks', ENUMS.taskStatus, tasks),
    countLine('inbox', ENUMS.inboxStatus, live(model, 'IN')),
    countLine('decisions', ENUMS.adrStatus, decisions),
    '',
    '## Recent activity', ...recentActivity(model), '',
  ].join('\n');
}

/**
 * Render both derived views.
 * @returns {{ todo: string, progress: string }} LF text with a trailing newline.
 */
export function renderViews(model) {
  return { todo: renderTodo(model), progress: renderProgress(model) };
}
