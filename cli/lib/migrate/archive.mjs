// v1 archive/ (dated files with tables or records, README index) -> v2
// archive/YYYY-MM.md (PROTOCOL Appendix B, "Files").
import { monthOf } from '../clock.mjs';
import { compareIds } from '../spec.mjs';
import { makeDraft, withField, withNote, withPart, answerLines, field, renderDraft } from './draft.mjs';
import { parseTables, parseV1, recordsOf, tableLineNumbers } from './v1.mjs';
import { mapTask } from './tasks.mjs';
import { mapInbox } from './inbox.mjs';
import { gateOf } from './vocab.mjs';
import { firstDate, idsIn, oneLine, prefixOf, rep, isHr, isFiller } from './util.mjs';

const CELL = {
  id: ['id', 'item id', 'item'],
  title: ['title'],
  epic: ['epic', 'from epic'],
  date: ['completed', 'resolved', 'closed', 'date', 'archived on'],
  type: ['type', 'gate', 'gate type'],
};

const col = (header, names) => header.findIndex((h) => names.includes(h));
const earliest = (a, b) => (a && b ? (a < b ? a : b) : (a ?? b));

/** Named cells of one table row, plus the cells that map to no known column. */
function cells(table, row) {
  const get = (names) => (col(table.header, names) >= 0 ? row.cells[col(table.header, names)] ?? '' : '');
  const used = Object.values(CELL).flatMap((names) => names.map((n) => col(table.header, [n]))).filter((i) => i >= 0);
  const extra = table.header.map((h, i) => [h, row.cells[i] ?? '']).filter(([, v], i) => !used.includes(i) && v !== '');
  return { id: get(CELL.id), title: get(CELL.title), epic: get(CELL.epic), date: get(CELL.date), type: get(CELL.type), extra };
}

function taskFromRow(c, closed, ctx) {
  let d = makeDraft('task', c.id, c.title, { file: 'archive', line: 0 });
  d = withField(d, 'status', 'done');
  d = withField(d, 'priority', 'normal');
  d = withField(d, 'blocked_by', 'none');
  d = withField(d, 'opened', earliest(ctx.firstMention(c.id), closed));
  d = withField(d, 'closed', closed);
  d = withNote(d, 'v1 archive table: priority and opened date were not recorded');
  d = c.extra.reduce((acc, [h, v]) => withNote(acc, `archive ${h}: ${v}`), d);
  return { ...d, meta: { epic: idsIn(c.epic).find((i) => i.startsWith('EPIC-')) ?? null, archived: true } };
}

function inFromRow(c, closed, ctx) {
  const g = gateOf(c.type);
  let d = makeDraft('in', c.id, c.title, { file: 'archive', line: 0 });
  d = withField(d, 'status', 'resolved');
  d = withField(d, 'gate', g.gate);
  d = withField(d, 'opened', earliest(ctx.firstMention(c.id), closed));
  d = withField(d, 'affects', idsIn(c.epic).find((i) => i.startsWith('EPIC-')) ?? 'none');
  d = withField(d, 'answered', closed);
  d = withField(d, 'closed', closed);
  d = withNote(d, 'v1 archive table: question and answer text were not recorded');
  if (c.type && !g.exact) d = withNote(d, `v1 gate: ${c.type}`);
  d = c.extra.reduce((acc, [h, v]) => withNote(acc, `archive ${h}: ${v}`), d);
  d = withPart(d, 'Question', [`(v1 archive) ${c.title}`]);
  d = withPart(d, 'Answer', answerLines(['Answer text was not kept in the v1 archive; see the backup under proma/.v1-backup-*/.']));
  return { ...d, meta: { archived: true } };
}

function rowDraft(c, fileDate, ctx) {
  const closed = firstDate(c.date) ?? fileDate ?? ctx.lastTick;
  const prefix = prefixOf(c.id);
  if (prefix === 'TASK') return taskFromRow(c, closed, ctx);
  if (prefix === 'IN') return inFromRow(c, closed, ctx);
  return null;
}

const terminal = (d) => (d.type === 'task' ? ['done', 'cancelled'].includes(field(d, 'status')) : field(d, 'status') === 'resolved');

function recordDrafts(parsed, ctx, fileDate) {
  return recordsOf(parsed).flatMap((rec) => {
    const prefix = rec.id.split('-')[0];
    if (!['TASK', 'IN'].includes(prefix)) return [];
    const m = prefix === 'TASK' ? mapTask(rec, ctx) : mapInbox(rec, ctx);
    const d = terminal(m.draft) ? withField(m.draft, 'closed', field(m.draft, 'closed') ?? fileDate ?? ctx.lastTick) : m.draft;
    return [{ ...d, meta: { ...d.meta, archived: terminal(d) } }];
  });
}

const textBlocks = (parsed) => [parsed.lead, ...parsed.sections.map((s) => s.text)];
const tablesOf = (parsed) => textBlocks(parsed).flatMap((b) => parseTables(b));

/** Prose lines outside tables, headings, rules and filler. */
function looseLines(parsed) {
  return textBlocks(parsed).flatMap((block) => {
    const covered = tableLineNumbers(block);
    return block.filter((l, i) => !covered.has(i + 1) && l.trim() !== '' && !/^#{1,6}\s/.test(l) && !isHr(l) && !isFiller(l));
  });
}

/**
 * Parse one dated v1 archive file. `fileDate` is the date in its name.
 * Returns { drafts, log, report }; `log` entries are { date, text }.
 */
export function parseArchiveFile(name, text, ctx, fileDate) {
  const parsed = parseV1(text);
  const date = fileDate ?? ctx.lastTick;
  const rows = tablesOf(parsed).flatMap((t) => t.rows.map((row) => ({ row, d: cells(t, row).id ? rowDraft(cells(t, row), fileDate, ctx) : null })));
  const recs = recordDrafts(parsed, ctx, fileDate);
  const log = [
    ...rows.filter(({ d }) => d === null).map(({ row }) => ({ date, text: `archive/${name} row: ${row.cells.join(' | ')}` })),
    ...looseLines(parsed).map((l) => ({ date, text: `archive/${name}: ${oneLine(l)}` })),
  ];
  const drafts = [...rows.flatMap(({ d }) => (d && !recs.some((r) => r.id === d.id) ? [d] : [])), ...recs];
  const report = rep('dropped', `archive/${name}`, `${drafts.length} record(s) -> archive/YYYY-MM.md, ${log.length} line(s) -> LOG.md`);
  return { drafts, log, report };
}

/** Fold archive/README.md into the drafts (IDs without a record become archive records). */
export function parseArchiveReadme(text, drafts, ctx) {
  const parsed = parseV1(text);
  let out = drafts;
  const log = [];
  for (const t of tablesOf(parsed)) {
    for (const row of t.rows) {
      const c = cells(t, row);
      const d = c.id && !out.some((x) => x.id === c.id) ? rowDraft(c, null, ctx) : null;
      if (d) out = [...out, withNote(d, 'created from archive/README.md')];
      log.push({ date: firstDate(row.cells.join(' ')) ?? ctx.lastTick, text: `archive/README.md row: ${row.cells.join(' | ')}` });
    }
  }
  const h1 = parsed.lead.filter((l) => /^# \S/.test(l)).map((l) => l.replace(/^#+\s*/, ''));
  [...h1, ...looseLines(parsed)].forEach((l) => log.push({ date: ctx.lastTick, text: `archive/README.md: ${oneLine(l)}` }));
  return { drafts: out, log, report: rep('dropped', 'archive/README.md', `index dropped; ${log.length} line(s) -> LOG.md`) };
}

/** Month stem (`2026-11`) of an archived draft's closed date. */
export const monthOfDraft = (d) => monthOf(field(d, 'closed')) ?? monthOf(field(d, 'opened'));

const byClosed = (a, b) => {
  const [x, y] = [field(a, 'closed'), field(b, 'closed')];
  return x < y ? -1 : x > y ? 1 : compareIds(a.id, b.id);
};

/** Group archived drafts into `proma/archive/YYYY-MM.md` files: [{ path, content }]. */
export function archiveFiles(drafts) {
  const months = new Map();
  for (const d of drafts) months.set(monthOfDraft(d), [...(months.get(monthOfDraft(d)) ?? []), d]);
  return [...months].sort(([a], [b]) => (a < b ? -1 : 1)).map(([month, list]) => {
    const body = [...list].sort(byClosed).map((d) => renderDraft(d).join('\n')).join('\n\n');
    return { path: `proma/archive/${month}.md`, content: `# Archive — ${month}\n\n${body}\n` };
  });
}
