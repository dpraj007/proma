// v1 epic record -> v2 EPIC draft (PROTOCOL Appendix B, "Epic").
import { makeDraft, withField, withNote, withFree, withPart } from './draft.mjs';
import { pick, leftovers, dateOf, pickedSubs } from './fields.mjs';
import { statusOf, emptyValue, pureEmpty } from './vocab.mjs';
import { oneLine, idsIn, rep, mergeReports, emptyReport } from './util.mjs';

const SPEC = {
  status: ['status'],
  opened: ['created', 'opened', 'date_opened', 'date', 'created_at'],
  closed: ['closed', 'completed', 'date_closed', 'date_completed'],
  exit: ['exit_criteria', 'exit_criterion', 'exit_conditions'],
  blockedBy: ['blocked_by'],
  blocks: ['blocks'],
  signoff: ['signoff', 'sign_off'],
};
const PLAIN = ['open', 'active', 'closed', 'pending_closure'];

/** Remove the common leading indentation of `lines`. */
export function dedent(lines) {
  const used = lines.filter((l) => l.trim() !== '');
  const indent = Math.min(...used.map((l) => /^\s*/.exec(l)[0].length));
  return lines.map((l) => l.slice(Number.isFinite(indent) ? indent : 0));
}

function statusPart(f, section) {
  const text = oneLine(f?.value ?? '');
  const mapped = statusOf('epic', text);
  const deferred = /defer/i.test(section ?? '');
  const closedSection = /closed/i.test(section ?? '');
  const status = mapped ?? (closedSection ? 'closed' : 'open');
  const notes = [];
  if (text !== '' && !PLAIN.includes(text.toLowerCase().replace(/[\s-]+/g, '_'))) notes.push(`v1 status: ${text}`);
  if (deferred && !/defer/i.test(text)) notes.push('v1 section: Deferred Epics');
  const warn = text !== '' && mapped === null ? `unrecognised status "${text}", set to ${status}` : null;
  return { status, notes, warn };
}

function exitLines(f) {
  if (!f) return ['<!-- no exit criteria recorded in v1 -->'];
  const text = /^[-*] \[[ xX]\]/.test(f.value) ? f.value : `- [ ] ${f.value}`;
  const own = pureEmpty(f.value) ? [] : [emptyValue(f.value).empty ? `<!-- v1 exit_criteria: ${oneLine(f.value)} -->` : text];
  const subs = f.subs.length ? dedent(f.subs) : [];
  const all = [...own, ...subs];
  return all.length ? all : ['<!-- no exit criteria recorded in v1 -->'];
}

const noteOf = (name, f) => (f && !pureEmpty(f.value) ? `v1 ${name}: ${oneLine(f.value)}` : null);

/**
 * Map one v1 epic record. `ctx`: { firstMention(id), lastMention(id), lastTick }.
 * Returns { draft, report }; `draft.meta` carries the v1 status and sign-off hint.
 */
export function mapEpic(rec, ctx) {
  const { got, rest } = pick(rec.fields, SPEC);
  const st = statusPart(got.status, rec.section);
  const opened = dateOf('opened', got.opened);
  const closed = dateOf('closed', got.closed);
  const left = leftovers(rest);
  let d = makeDraft('epic', rec.id, rec.title, { file: rec.file ?? 'ROADMAP.md', line: rec.line, raw: rec.raw });
  d = withField(d, 'status', st.status);
  d = withField(d, 'opened', opened.date ?? ctx.firstMention(rec.id) ?? ctx.lastTick);
  if (st.status === 'closed') d = withField(d, 'closed', closed.date ?? ctx.lastMention(rec.id) ?? ctx.lastTick);
  const droppedClosed = st.status !== 'closed' && closed.date ? `v1 closed: ${closed.date}` : null;
  const notes = [...st.notes, opened.note, closed.note, droppedClosed, noteOf('blocked_by', got.blockedBy), noteOf('blocks', got.blocks),
    got.opened && !opened.date ? `v1 opened: ${oneLine(got.opened.value)}` : null, ...left.notes].filter(Boolean);
  d = notes.reduce(withNote, d);
  const extra = [...pickedSubs(got, ['exit']), ...left.free];
  d = withFree(d, [...rec.body, ...(extra.length ? ['', ...extra] : [])]);
  d = withPart(d, 'Exit criteria', exitLines(got.exit));
  const signoff = got.signoff ? idsIn(got.signoff.value).find((i) => i.startsWith('IN-')) : null;
  const where = `${d.src.file}:${rec.line} ${rec.id}`;
  const report = mergeReports(
    rep('mapped', where, `status -> ${st.status}`),
    st.warn ? rep('warnings', where, st.warn) : emptyReport(),
  );
  return { draft: { ...d, meta: { statusV1: st.status, signoff: signoff ?? null } }, report };
}
