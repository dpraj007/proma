// v1 task record -> v2 TASK draft (PROTOCOL Appendix B, "Task").
import { makeDraft, withField, withNote, withFree } from './draft.mjs';
import { pick, leftovers, dateOf, idList, joinIds, joined, pickedSubs } from './fields.mjs';
import { priorityOf, statusOf, isBare, emptyValue, pureEmpty, tokens } from './vocab.mjs';
import { oneLine, rep, mergeReports, emptyReport } from './util.mjs';

const SPEC = {
  status: ['status'],
  priority: ['priority'],
  epic: ['epic'],
  blocked: ['blocked_by', 'blockedby', 'blocked'],
  opened: ['created', 'opened', 'date_opened', 'date', 'created_at', 'date_created'],
  closed: ['completed', 'closed', 'date_completed', 'date_closed', 'finished'],
  started: ['started', 'date_started'],
  stale: ['stale'],
  summary: ['summary'],
  outcome: ['outcome'],
};

function statusPart(f, section) {
  const text = oneLine(f?.value ?? '');
  const mapped = statusOf('task', text);
  const fromSection = /complet|done/i.test(section ?? '') ? 'done' : 'open';
  const status = mapped ?? fromSection;
  const note = text === '' || isBare(text, status) ? null : `v1 status: ${text}`;
  const warn = text !== '' && mapped === null ? `unrecognised status "${text}", set to ${status}` : null;
  return { status, note, warn };
}

function priorityPart(f) {
  if (!f || pureEmpty(f.value)) return { priority: 'normal', note: 'priority not set in v1' };
  const text = oneLine(f.value);
  const p = priorityOf(text);
  if (p === null) return { priority: 'normal', note: `v1 priority: ${text}` };
  return { priority: p, note: tokens(text).length > 1 ? `v1 priority: ${text}` : null };
}

function blockedPart(f) {
  if (!f) return { ids: [], note: null };
  const e = emptyValue(f.value);
  if (e.empty) return { ids: [], note: e.prose ? `v1 blocked_by: ${oneLine(f.value)}` : null };
  const { ids, others, residue } = idList(f.value, ['TASK', 'IN']);
  const clean = residue === '' && others.length === 0;
  return { ids, note: clean ? null : `v1 blocked_by: ${oneLine(f.value)}` };
}

function epicPart(f) {
  if (!f) return { epic: null, note: null };
  const { ids } = idList(f.value, ['EPIC']);
  const bare = ids.length === 1 && oneLine(f.value) === ids[0];
  return { epic: ids[0] ?? null, note: bare ? null : `v1 epic: ${oneLine(f.value)}` };
}

const textField = (d, key, f) => (f && !pureEmpty(f.value) ? withField(d, key, joined(f)) : d);

/**
 * Map one v1 task record. Returns { draft, report }. `draft.meta` carries what
 * reconcile still has to resolve (blocked ids, started date, stale flag, epic).
 */
export function mapTask(rec, { section } = {}) {
  const { got, rest } = pick(rec.fields, SPEC);
  const st = statusPart(got.status, rec.section ?? section);
  const pr = priorityPart(got.priority);
  const bl = blockedPart(got.blocked);
  const ep = epicPart(got.epic);
  const opened = dateOf('opened', got.opened);
  const closed = dateOf('closed', got.closed);
  const started = dateOf('started', got.started);
  const left = leftovers(rest);
  let d = makeDraft('task', rec.id, rec.title, { file: rec.file ?? 'BACKLOG.md', line: rec.line, raw: rec.raw });
  d = withField(d, 'status', st.status);
  d = withField(d, 'priority', pr.priority);
  d = withField(d, 'blocked_by', joinIds(bl.ids));
  d = textField(textField(d, 'summary', got.summary), 'outcome', got.outcome);
  d = [st.note, pr.note, bl.note, ep.note, opened.note, closed.note, left.notes].flat().filter(Boolean).reduce(withNote, d);
  const extra = [...pickedSubs(got, ['summary', 'outcome']), ...left.free];
  d = withFree(d, [...rec.body, ...(extra.length ? ['', ...extra] : [])]);
  const meta = {
    v1: true, blocked: bl.ids, epic: ep.epic, epicNote: got.epic ? oneLine(got.epic.value) : null, opened: opened.date,
    closed: closed.date, started: started.date, startedText: got.started ? oneLine(got.started.value) : null,
    stale: /^(true|yes|1)$/i.test(oneLine(got.stale?.value ?? '')), statusText: oneLine(got.status?.value ?? ''),
    statusMapped: st.status, openedText: got.opened ? oneLine(got.opened.value) : null,
  };
  const where = `${d.src.file}:${rec.line} ${rec.id}`;
  const report = mergeReports(
    st.warn ? rep('warnings', where, st.warn) : emptyReport(),
    rep('mapped', where, `status -> ${st.status}, priority -> ${pr.priority}`),
  );
  return { draft: { ...d, meta }, report };
}
