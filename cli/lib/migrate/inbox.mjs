// v1 inbox item -> v2 IN draft (PROTOCOL Appendix B, "Inbox item").
import { makeDraft, withField, withNote, withFree, withPart, answerLines } from './draft.mjs';
import { pick, leftovers, dateOf, idList, joinIds, pickedSubs } from './fields.mjs';
import { statusOf, gateOf, flagOf, emptyValue, pureEmpty, isBare } from './vocab.mjs';
import { oneLine, rep, mergeReports, emptyReport, trimBlank, unique } from './util.mjs';

const SPEC = {
  status: ['status'],
  gate: ['gate_type', 'gate', 'type'],
  opened: ['date_opened', 'opened', 'created', 'date', 'created_at'],
  answered: ['date_answered', 'answered', 'answered_on'],
  closed: ['date_resolved', 'resolved', 'closed', 'date_closed', 'resolved_on'],
  blocking: ['blocking', 'blocks'],
  flag: ['flag'],
};
const AFFECTS_KEYS = ['affects', 'informs'];
const PLACEHOLDER_RE = /^\s*<!--\s*(?:human fills in here|fill in your answer here|answer below this line)\s*-->\s*$/i;
const INLINE_ANSWER_RE = /^\*\*Answer:?\*\*:?\s*(.*)$/i;
const PART_RE = /^####\s+(\S.*?)\s*$/;

/** Split an IN body into { free, named: { context, question, answer }, extra[], inline } (inline = `**Answer:**` text). */
export function parseBody(lines) {
  const free = [];
  const named = {};
  const extra = [];
  const inline = [];
  let cur = null; // { key | name, lines }
  let capture = false;
  const close = () => {
    if (!cur) return;
    if (cur.extra) extra.push({ name: cur.name, lines: cur.lines });
    else named[cur.key] = [...(named[cur.key] ?? []), ...cur.lines];
    cur = null;
  };
  const sink = (l) => (cur ? cur.lines : free).push(l);
  for (const l of lines) {
    const head = PART_RE.exec(l);
    const ans = INLINE_ANSWER_RE.exec(l.trim());
    if (capture && (l.trim() === '' || /^\*\*[^*]+:?\*\*/.test(l.trim()))) capture = false;
    if (head) {
      close();
      capture = false;
      const key = head[1].toLowerCase();
      cur = ['context', 'question', 'answer'].includes(key) ? { key, lines: [] } : { name: head[1], extra: true, lines: [] };
    } else if (ans && cur?.key !== 'answer') {
      capture = true;
      if (ans[1] !== '') inline.push(ans[1]);
    } else if (capture) {
      inline.push(l.trim());
    } else {
      sink(l);
    }
  }
  close();
  return { free, named, extra, inline };
}

const answerText = (lines) => trimBlank(lines.filter((l) => !PLACEHOLDER_RE.test(l)));

function statusPart(f, hasAnswer) {
  const text = oneLine(f?.value ?? '');
  const mapped = statusOf('in', text) ?? 'open';
  const unknown = text !== '' && statusOf('in', text) === null;
  const downgraded = mapped !== 'open' && !hasAnswer;
  const status = downgraded ? 'open' : mapped;
  const notes = [];
  if (text !== '' && !isBare(text, status) && !['pending'].includes(text.toLowerCase())) notes.push(`v1 status: ${text}`);
  if (downgraded) notes.push('no answer text found, so the item stays open');
  const warn = unknown ? `unrecognised status "${text}", set to open` : downgraded ? `status "${text}" without answer text, set to open` : null;
  return { status, notes, warn };
}

function gatePart(f) {
  if (!f || emptyValue(f.value).empty) {
    return { gate: 'decision', note: f && !pureEmpty(f.value) ? `v1 gate: ${oneLine(f.value)}` : 'gate not set in v1', text: '' };
  }
  const text = oneLine(f.value);
  const g = gateOf(text);
  return { gate: g.gate, note: g.exact ? null : `v1 gate: ${text}`, text };
}

function affectsPart(rest, blockingField) {
  const own = rest.filter((f) => AFFECTS_KEYS.includes(f.key));
  const others = rest.filter((f) => !AFFECTS_KEYS.includes(f.key));
  const notes = [];
  let ids = [];
  for (const f of own) {
    const { ids: found, residue } = idList(f.value, ['EPIC', 'TASK', 'IN', 'ADR']);
    ids = [...ids, ...found];
    if (residue !== '' && !pureEmpty(f.value)) notes.push(`v1 ${f.rawKey.toLowerCase()}: ${oneLine(f.value)}`);
  }
  const block = blockingField ? idList(blockingField.value, ['TASK', 'EPIC']) : { ids: [], residue: '' };
  if (blockingField && block.residue !== '' && !pureEmpty(blockingField.value)) notes.push(`v1 blocking: ${oneLine(blockingField.value)}`);
  return { ids: unique([...ids, ...block.ids]), tasks: block.ids.filter((i) => i.startsWith('TASK-')), notes, others };
}

function bodyParts(d, body, hasAnswer, answer) {
  const out = body.named.context ? withPart(d, 'Context', body.named.context) : d;
  const question = body.named.question ?? body.free;
  const qLines = trimBlank(question);
  const withQ = withPart(out, 'Question', qLines.length ? qLines : ['<!-- no question text in v1 -->']);
  const withA = withPart(withQ, 'Answer', answerLines(hasAnswer ? answer : []));
  return body.extra.reduce((acc, p) => withPart(acc, p.name, p.lines), withA);
}

/**
 * Map one v1 inbox item. `ctx` supplies date fallbacks:
 * { firstMention(id), lastTick }. Returns { draft, report }.
 */
export function mapInbox(rec, ctx) {
  const body = parseBody(rec.body);
  const answer = answerText([...(body.named.answer ?? []), ...body.inline]);
  const hasAnswer = answer.length > 0;
  const { got, rest } = pick(rec.fields, SPEC);
  const aff = affectsPart(rest, got.blocking);
  const st = statusPart(got.status, hasAnswer);
  const gt = gatePart(got.gate);
  const opened = dateOf('opened', got.opened);
  const answered = dateOf('answered', got.answered);
  const closed = dateOf('closed', got.closed);
  const openedDate = opened.date ?? ctx.firstMention(rec.id) ?? ctx.lastTick;
  const left = leftovers(aff.others.filter((f) => !SPEC.blocking.includes(f.key)));
  let d = makeDraft('in', rec.id, rec.title, { file: rec.file ?? 'INBOX.md', line: rec.line, raw: rec.raw });
  d = withField(d, 'status', st.status);
  d = withField(d, 'gate', gt.gate);
  d = withField(d, 'opened', openedDate);
  d = withField(d, 'affects', joinIds(aff.ids));
  if (['answered', 'resolved'].includes(st.status)) d = withField(d, 'answered', answered.date ?? closed.date ?? openedDate);
  if (st.status === 'resolved') d = withField(d, 'closed', closed.date ?? answered.date ?? openedDate);
  const flag = flagOf(got.flag?.value);
  const flagNote = got.flag && !pureEmpty(got.flag.value) && !flag ? `v1 flag: ${oneLine(got.flag.value)}` : null;
  if (flag && st.status === 'open') d = withField(d, 'flag', flag);
  const openedNote = opened.date ? opened.note : got.opened ? `v1 opened: ${oneLine(got.opened.value)}` : null;
  const notes = [...st.notes, gt.note, openedNote, answered.note, closed.note, flagNote, ...aff.notes, ...left.notes].filter(Boolean);
  d = notes.reduce(withNote, d);
  d = bodyParts(d, body, hasAnswer, answer);
  const extra = [...pickedSubs(got), ...left.free];
  d = withFree(d, [...(body.named.question ? body.free : []), ...(extra.length ? ['', ...extra] : [])]);
  const meta = {
    blockingTasks: aff.tasks, gateText: gt.text, statusText: oneLine(got.status?.value ?? ''), hasAnswer,
    signoffShaped: /sign-?off/i.test(rec.title) || /on approval/i.test(rec.body.join('\n')),
    droppedFlag: flag && st.status !== 'open' ? flag : null,
  };
  const where = `${d.src.file}:${rec.line} ${rec.id}`;
  const report = mergeReports(
    rep('mapped', where, `status -> ${st.status}, gate -> ${gt.gate}`),
    st.warn ? rep('warnings', where, st.warn) : emptyReport(),
    meta.droppedFlag ? rep('dropped', where, `flag ${meta.droppedFlag} dropped (item is not open)`) : emptyReport(),
  );
  return { draft: { ...d, meta }, report };
}
