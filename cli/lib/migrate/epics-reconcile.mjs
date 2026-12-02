// Epic closure repairs (PROTOCOL §11, Appendix B): a pending_closure or
// closed epic needs a sign-off IN and no open tasks; otherwise it is open.
import { makeDraft, withField, withNote, withPart, answerLines, field, withoutField } from './draft.mjs';
import { mintId, isTerminal } from './reconcile.mjs';
import { rep, mergeReports } from './util.mjs';

const signoffText = /sign-?off|clos(?:e|ure)/i;

/** The sign-off IN of `epic`: an explicit v1 `signoff`, else the newest IN that names it and looks like one. */
export function findSignoff(m, epic) {
  const ins = [...m.ins, ...m.archive.filter((d) => d.type === 'in')];
  const explicit = epic.meta?.signoff ? ins.find((i) => i.id === epic.meta.signoff) : null;
  if (explicit) return explicit;
  const names = (i) => (field(i, 'affects') ?? 'none').split(',').map((s) => s.trim()).includes(epic.id);
  const likely = ins.filter((i) => names(i) && (field(i, 'gate') === 'signoff' || i.meta?.signoffShaped || signoffText.test(i.title)));
  return [...likely].sort((a, b) => (field(b, 'opened') < field(a, 'opened') ? -1 : 1))[0] ?? null;
}

function reopen(epic, reason) {
  const prior = epic.meta.statusV1;
  const closed = field(epic, 'closed');
  let out = withField(epic, 'status', 'open');
  out = withoutField(out, 'closed');
  out = withNote(out, `v1 status ${prior}${closed ? ` (closed ${closed})` : ''}, ${reason}`);
  return out;
}

/** Reconstructed, resolved sign-off IN for a v1 epic that was closed without one. */
function reconstructedSignoff(m, epic) {
  const id = mintId(m, 'IN');
  const date = field(epic, 'closed');
  let d = makeDraft('in', id, `Sign-off: close ${epic.id}`, { file: 'archive', line: 0 });
  d = ['status:resolved', 'gate:signoff', `opened:${date}`, `affects:${epic.id}`, `answered:${date}`, `closed:${date}`]
    .reduce((acc, kv) => withField(acc, kv.slice(0, kv.indexOf(':')), kv.slice(kv.indexOf(':') + 1)), d);
  d = withNote(d, 'reconstructed by proma migrate; protocol 1.x kept no sign-off record for this closed epic');
  d = withPart(d, 'Question', [`Sign-off for closing ${epic.id} (reconstructed).`]);
  d = withPart(d, 'Answer', answerLines([`${epic.id} was closed on ${date} in protocol 1.x.`]));
  return { ...d, meta: { archived: true } };
}

const setGate = (i) => (field(i, 'gate') === 'signoff' ? i : withNote(withField(i, 'gate', 'signoff'),
  `gate set to signoff: sign-off item of an epic (v1 gate: ${i.meta?.gateText || 'unset'})`));

function settleEpic(m, epic) {
  const status = field(epic, 'status');
  if (!['pending_closure', 'closed'].includes(status)) return { m, epic, warn: null };
  const open = m.tasks.filter((t) => field(t, 'epic') === epic.id && !isTerminal(t));
  if (open.length > 0) {
    const reason = `reopened: ${open.length} task(s) not done (${open.slice(0, 5).map((t) => t.id).join(', ')}${open.length > 5 ? ', ...' : ''})`;
    return { m, epic: reopen(epic, reason), warn: `${status} but ${reason}` };
  }
  const found = findSignoff(m, epic);
  if (found) {
    const fixed = setGate(found);
    const swap = (list) => list.map((i) => (i === found ? fixed : i));
    return { m: { ...m, ins: swap(m.ins), archive: swap(m.archive) }, epic: withField(epic, 'signoff', found.id), warn: null };
  }
  if (status === 'pending_closure') return { m, epic: reopen(epic, 'reopened: no sign-off item names it'), warn: 'pending_closure without a sign-off item, set to open' };
  const made = reconstructedSignoff(m, epic);
  return { m: { ...m, archive: [...m.archive, made] }, epic: withField(epic, 'signoff', made.id), warn: `closed without a sign-off item; ${made.id} reconstructed in the archive` };
}

/** Apply the closure rules to every epic. */
export function settleEpics(m) {
  let cur = m;
  const warnings = [];
  const epics = m.epics.map((e) => {
    const r = settleEpic(cur, e);
    cur = r.m;
    if (r.warn) warnings.push(rep('warnings', `ROADMAP.md:${e.src.line} ${e.id}`, r.warn));
    return r.epic;
  });
  return { ...cur, epics, report: mergeReports(cur.report, ...warnings) };
}
