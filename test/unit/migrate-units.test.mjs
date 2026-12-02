// Unit tests for the small pure pieces of cli/lib/migrate.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { statusOf, priorityOf, gateOf, flagOf, emptyValue, isBare, tokens } from '../../cli/lib/migrate/vocab.mjs';
import { parseV1, parseField, parseTables, keyOf, recordsOf } from '../../cli/lib/migrate/v1.mjs';
import * as util from '../../cli/lib/migrate/util.mjs';
import { pick, leftovers, dateOf, idList, joinIds } from '../../cli/lib/migrate/fields.mjs';
import { makeDraft, withField, withNote, withPart, withFree, withoutField, field, renderDraft, answerLines, partLines } from '../../cli/lib/migrate/draft.mjs';
import { registeredFile, validPattern } from '../../cli/lib/migrate/extensions.mjs';
import { customBlockLines, localRulesSection } from '../../cli/lib/migrate/instructions.mjs';
import { detectVersion } from '../../cli/lib/migrate/detect.mjs';
import { historyLines, parseFlags, splitSections, sortLog } from '../../cli/lib/migrate/state.mjs';
import { dedent } from '../../cli/lib/migrate/epics.mjs';
import { parseBody } from '../../cli/lib/migrate/inbox.mjs';
import { archiveFiles, monthOfDraft } from '../../cli/lib/migrate/archive.mjs';
import { renderReport } from '../../cli/lib/migrate/report.mjs';
import { mintId, emptyModel, isTerminal } from '../../cli/lib/migrate/reconcile.mjs';

test('statusOf: first recognised token wins, emoji and parentheses are stripped', () => {
  assert.equal(statusOf('task', 'done (shipped v2)'), 'done');
  assert.equal(statusOf('task', '🏆 done'), 'done');
  assert.equal(statusOf('task', '✅'), 'done');
  assert.equal(statusOf('task', 'In Progress (notebook)'), 'in_progress');
  assert.equal(statusOf('task', 'blocked (TASK-029)'), 'blocked');
  assert.equal(statusOf('task', 'on hold'), 'blocked');
  assert.equal(statusOf('task', 'Won\'t fix, canceled'), 'cancelled');
  assert.equal(statusOf('task', 'to do'), 'open');
  assert.equal(statusOf('task', 'wibble'), null);
  assert.equal(statusOf('epic', 'active'), 'open');
  assert.equal(statusOf('epic', 'pending closure'), 'pending_closure');
  assert.equal(statusOf('epic', 'completed'), 'closed');
  assert.equal(statusOf('epic', 'on_hold'), 'open');
  assert.equal(statusOf('in', 'Pending'), 'open');
  assert.equal(statusOf('in', 'consumed'), 'resolved');
  assert.equal(statusOf('adr', 'accepted (revisit in Q1)'), 'accepted');
  assert.equal(statusOf('adr', 'under review'), 'proposed');
  assert.equal(statusOf('adr', 'replaced'), 'superseded');
  assert.deepEqual(tokens('⛔ Blocked!'), ['blocked', 'blocked']);
  assert.equal(isBare('Open', 'open'), true);
  assert.equal(isBare('open (x)', 'open'), false);
});

test('priorityOf, gateOf, flagOf', () => {
  assert.deepEqual(['P0', 'P1', 'p2', 'P3'].map(priorityOf), ['critical', 'high', 'normal', 'low']);
  assert.equal(priorityOf('normal (spawned from TASK-015)'), 'normal');
  assert.equal(priorityOf('medium'), 'normal');
  assert.equal(priorityOf('whenever'), null);
  assert.equal(priorityOf(''), null);
  const gates = { scope: 'decision', delivery: 'signoff', external: 'decision', budget: 'resource', destructive: 'decision', advisory: 'info', review: 'review', methodology: 'methodology' };
  for (const [from, to] of Object.entries(gates)) assert.deepEqual(gateOf(from), { gate: to, exact: true });
  assert.deepEqual(gateOf('wibble'), { gate: 'decision', exact: false });
  assert.deepEqual([flagOf('🔴'), flagOf('Yellow'), flagOf('🟡'), flagOf('(empty)'), flagOf(undefined)], ['red', 'yellow', 'yellow', null, null]);
});

test('emptyValue recognises placeholders and keeps their prose', () => {
  assert.deepEqual(emptyValue('(none)'), { empty: true, prose: '' });
  assert.deepEqual(emptyValue(''), { empty: true, prose: '' });
  assert.deepEqual(emptyValue('(empty — TASK-018 done)'), { empty: true, prose: 'TASK-018 done' });
  assert.deepEqual(emptyValue('(filled on completion)'), { empty: true, prose: '' });
  assert.equal(emptyValue('real text').empty, false);
});

test('v1 parser: fields, sub-lines, sections, headings that are not records, fences', () => {
  assert.deepEqual(parseField('- **Date opened:** 2026-11-05'), { key: 'date_opened', rawKey: 'Date opened', value: '2026-11-05' });
  assert.equal(parseField('- **key**: value').value, 'value');
  assert.equal(parseField('- **Bold only** text'), null);
  assert.equal(parseField('plain'), null);
  assert.equal(keyOf('Gate type:'), 'gate_type');
  const text = ['# T', 'intro', '', '---', '## Active', 'note under active', '### TASK-001 — One', '- **a:** 1', '  - sub', '', 'body', '---', '### Heading only', 'more',
    '```', '### TASK-009 — in fence', '```', '## Done', '_(filler)_', '### EXP — Prefix', '- **location:** x'].join('\n');
  const p = parseV1(text);
  assert.deepEqual(p.lead, ['# T', 'intro']);
  assert.deepEqual(p.sections.map((s) => s.title), [null, 'Active', 'Done']);
  const [r] = recordsOf(p).slice(0, 1);
  assert.equal(r.id, 'TASK-001');
  assert.deepEqual(r.fields[0].subs, ['  - sub']);
  assert.deepEqual(r.body, ['body']);
  assert.equal(r.section, 'Active');
  assert.ok(p.sections[1].text.includes('### Heading only'));
  assert.ok(p.sections[1].text.includes('### TASK-009 — in fence'));
  assert.equal(recordsOf(p).length, 2);
  assert.equal(recordsOf(p)[1].id, 'EXP');
});

test('tables: header, separator, rows with line numbers', () => {
  const t = parseTables(['x', '| A | B |', '|---|---|', '| 1 | 2 |', '| 3 | 4 |', '', '| C |', '|---|', '| 5 |', '', '| not a table |']);
  assert.equal(t.length, 2);
  assert.deepEqual(t[0].header, ['a', 'b']);
  assert.deepEqual(t[0].rows.map((r) => [r.cells, r.line]), [[['1', '2'], 4], [['3', '4'], 5]]);
});

test('util helpers', () => {
  assert.equal(util.oneLine('  a\tb\n c  '), 'a b c');
  assert.deepEqual(util.datesIn('x 2026-11-05_y 2026-13-45 2026-11-06'), ['2026-11-05', '2026-11-06']);
  assert.equal(util.firstDate('none'), null);
  assert.deepEqual(util.idsIn('TASK-001, IN-2 and EPIC-03 TASK-001 TASK-001-x EXP-1'), ['TASK-001', 'IN-2', 'EPIC-03']);
  assert.equal(util.prefixOf('TASK-001'), 'TASK');
  assert.equal(util.prefixOf('x'), null);
  assert.equal(util.isHr('---'), true);
  assert.equal(util.isFiller('_(none)_'), true);
  assert.deepEqual(util.trimBlank(['', 'a', '', '']), ['a']);
  assert.deepEqual(util.trimTrailingRules(['a', '', '---', '']), ['a']);
  assert.equal(util.fenceFor(['```x', '````']), '`````');
  assert.deepEqual(util.verbatim('L', ['', 'a', '']), ['**L**', '', '```text', 'a', '```']);
  assert.deepEqual(util.splitList('a | b, c; d and e'), ['a', 'b', 'c', 'd', 'e']);
  assert.deepEqual(util.mergeReports(util.rep('mapped', 'w', 't'), undefined, util.rep('notes', 'w2', 't2')).mapped, [{ where: 'w', text: 't' }]);
  assert.equal(util.squash(' a   b '), 'a b');
  assert.deepEqual(util.unique([1, 1, 2]), [1, 2]);
});

test('field helpers: pick, leftovers, dateOf, idList', () => {
  const fields = [{ key: 'status', rawKey: 'Status', value: 'x', subs: [] }, { key: 'status', rawKey: 'Status', value: 'y', subs: [] },
    { key: 'owner', rawKey: 'Owner', value: 'sam', subs: ['  - a', '  - b'] }];
  const { got, rest } = pick(fields, { status: ['status'], priority: ['priority'] });
  assert.equal(got.status.value, 'x');
  assert.equal(got.priority, undefined);
  assert.equal(rest.length, 2);
  assert.deepEqual(leftovers(rest), { notes: ['Status: y', 'Owner: sam'], free: ['- a', '- b'] });
  assert.deepEqual(dateOf('opened', { value: '2026-11-05' }), { date: '2026-11-05', note: null });
  assert.deepEqual(dateOf('opened', { value: '2026-11-05 (ish)' }), { date: '2026-11-05', note: 'v1 opened: 2026-11-05 (ish)' });
  assert.deepEqual(dateOf('opened', { value: '(empty)' }), { date: null, note: null });
  assert.deepEqual(dateOf('opened', undefined), { date: null, note: null });
  assert.deepEqual(idList('TASK-1 | EPIC-2 text', ['TASK']), { ids: ['TASK-1'], others: ['EPIC-2'], residue: 'EPIC-2 text' });
  assert.equal(joinIds([]), 'none');
  assert.equal(joinIds(['A-1', 'B-2']), 'A-1, B-2');
});

test('drafts render fields in canonical order with the note last and parts after the prose', () => {
  let d = makeDraft('task', 'TASK-001', ' Title ');
  d = withField(withField(withField(d, 'opened', '2026-11-01'), 'status', 'open'), 'zzz', 'extra');
  d = withNote(withNote(d, 'a'), '   ');
  d = withNote(d, 'b');
  d = withFree(d, ['', 'prose', '']);
  d = withPart(withPart(d, 'Context', ['c']), 'Context', ['c2']);
  assert.deepEqual(renderDraft(d), ['### TASK-001 — Title', '- status: open', '- opened: 2026-11-01', '- zzz: extra', '- note: a; b', '', 'prose', '', '#### Context', 'c2']);
  assert.equal(field(d, 'status'), 'open');
  assert.equal(field(withoutField(d, 'status'), 'status'), undefined);
  assert.deepEqual(partLines(d, 'Context'), ['c2']);
  assert.deepEqual(answerLines(['', 'x']), ['<!-- answer below this line -->', 'x']);
  assert.equal(makeDraft('task', 'TASK-002', '').title, 'TASK-002');
});

test('extension registry helpers', () => {
  assert.equal(registeredFile('`proma/experiments/EXP-NNN-<slug>.md`'), 'experiments/');
  assert.equal(registeredFile('proma/obs.md'), 'obs.md');
  assert.equal(registeredFile('proma/obs'), 'obs/');
  assert.equal(registeredFile('proma/obs/'), 'obs/');
  assert.equal(registeredFile('EXP-NNN.md'), null);
  assert.equal(registeredFile('../escape/'), null);
  assert.equal(registeredFile('C:/x'), null);
  assert.equal(registeredFile(''), null);
  assert.equal(validPattern('`OBS-\\d{3}`'), 'OBS-\\d{3}');
  assert.equal(validPattern('('), null);
  assert.equal(validPattern(''), null);
});

test('instructions: stock v1 block lines are recognised, edits are returned', () => {
  const stock = '<!-- PROMA:START -->\n## ProMa — Project Management Protocol\n\n**You are the Project Manager for Anything.** You hold the plan, the backlog, the inbox, and the decision log. Your terminal goal is delivering the project\'s epics.\n<!-- PROMA:END -->\n';
  assert.deepEqual(customBlockLines(stock), []);
  assert.deepEqual(customBlockLines(stock.replace('<!-- PROMA:END -->', 'A new rule.\n<!-- PROMA:END -->')), ['A new rule.']);
  assert.deepEqual(customBlockLines('no block'), []);
  assert.deepEqual(customBlockLines('<!-- PROMA:START v2 -->\nx\n<!-- PROMA:END -->'), []);
  assert.deepEqual(customBlockLines('<!-- PROMA:START -->\nunterminated'), []);
  assert.match(localRulesSection(['r1']), /## ProMa v1 local rules[\s\S]*r1/);
});

test('detectVersion', () => {
  const state = (text) => ({ state: { text }, roadmap: null, backlog: null, inbox: null });
  assert.equal(detectVersion({ state: null }).kind, 'none');
  assert.deepEqual(detectVersion(state('---\nprotocol: 2.0\n---\n')), { kind: 'v2', version: '2.0' });
  assert.equal(detectVersion(state('---\nprotocol: 2.7\n---\n')).kind, 'v2');
  assert.equal(detectVersion(state('---\nprotocol: 3.0\n---\n')).kind, 'newer');
  assert.equal(detectVersion(state('---\nprotocol: 1.4\n---\n')).kind, 'v1');
  assert.equal(detectVersion(state('---\nprotocol: banana\n---\n')).kind, 'unknown');
  assert.equal(detectVersion(state('# STATE\n- **last_tick:** 2026-01-01\n')).kind, 'v1');
  assert.equal(detectVersion(state('# STATE\nnothing\n')).kind, 'unknown');
  assert.equal(detectVersion({ state: { text: '# STATE\n' }, roadmap: { text: '## Active\n' } }).kind, 'v1');
});

test('STATE helpers: sections, history lines, flags, log ordering', () => {
  const { lead, sections } = splitSections('# S\n- **a:** 1\n## One\nx\n```\n## not a heading\n```\n## Two\n');
  assert.equal(lead.length, 2);
  assert.deepEqual(sections.map((s) => s.title), ['One', 'Two']);
  const lines = historyLines('Weekly Summary (tick-07)', ['_Week of 2026-10-27 to 2026-11-02_', '- **Shipped:** x', '- 2026-10-01 - dated', '- 2026-10-02: colon', '', '---'], '2026-12-01');
  assert.deepEqual(lines.map((l) => l.date), ['2026-11-02', '2026-11-02', '2026-10-01', '2026-10-02']);
  assert.match(lines[0].text, /^Weekly Summary \(tick-07\): _Week of/);
  assert.equal(historyLines('Progress Log', ['- plain'], '2026-12-01')[0].text, 'plain');
  assert.deepEqual(sortLog([{ date: '2026-02-01', text: 'b' }, { date: '2026-01-01', text: 'a' }, { date: '2026-02-01', text: 'c' }]).map((e) => e.text), ['a', 'b', 'c']);
  const f = parseFlags(['### Red', '- 🔴 **IN-1** — a', '### Yellow', '- IN-2: b', '- ~~IN-3~~ done', '- (none)', '- no id here', '']);
  assert.deepEqual(f.flags, [{ color: 'red', id: 'IN-1', reason: 'a' }, { color: 'yellow', id: 'IN-2', reason: 'b' }]);
  assert.equal(f.struck.length, 1);
  assert.deepEqual(f.stray, ['- no id here']);
});

test('inbox body parsing and epic dedent', () => {
  const b = parseBody(['free', '#### Context', 'c', '#### Question', 'q', '**Answer:** inline', 'more inline', '', 'after', '#### Notes', 'n', '#### Answer', 'a']);
  assert.deepEqual(b.free, ['free']);
  assert.deepEqual(b.named.context, ['c']);
  assert.deepEqual(b.named.question, ['q', '', 'after']);
  assert.deepEqual(b.inline, ['inline', 'more inline']);
  assert.deepEqual(b.extra, [{ name: 'Notes', lines: ['n'] }]);
  assert.deepEqual(b.named.answer, ['a']);
  assert.deepEqual(dedent(['    - a', '      - b', '']), ['- a', '  - b', '']);
  assert.deepEqual(dedent([]), []);
});

test('archive grouping: month files, ordered by closed date then ID', () => {
  const mk = (id, closed) => withField(withField(makeDraft('task', id, 't'), 'status', 'done'), 'closed', closed);
  const files = archiveFiles([mk('TASK-003', '2026-11-05'), mk('TASK-001', '2026-11-05'), mk('TASK-002', '2026-10-30')]);
  assert.deepEqual(files.map((f) => f.path), ['proma/archive/2026-10.md', 'proma/archive/2026-11.md']);
  assert.ok(files[1].content.indexOf('TASK-001') < files[1].content.indexOf('TASK-003'));
  assert.ok(files[0].content.startsWith('# Archive — 2026-10\n'));
  assert.equal(monthOfDraft(mk('TASK-004', '2026-11-05')), '2026-11');
});

test('report text lists every section and the check findings', () => {
  const report = { mapped: [{ where: 'w', text: 't' }], notes: [], unmigrated: [], dropped: [], warnings: [{ where: 'x', text: 'y' }] };
  const counts = { epics: 1, tasks: 2, archivedTasks: 0, ins: 3, archivedIns: 0, adrs: 4, ext: 0, logLines: 5 };
  const text = renderReport({ today: '2026-12-02', agent: 'unknown', mode: 'write', report, check: { errors: 0, warnings: 1, findings: [{ severity: 'warning', rule: 'r', file: 'f', line: 3, message: 'm' }] }, counts });
  assert.match(text, /- w: t/);
  assert.match(text, /- warning r f:3: m/);
  assert.match(text, /backup/);
  assert.match(renderReport({ today: 'd', agent: 'a', mode: 'dry-run', report, check: null, counts }), /only this report was written[\s\S]*not run/);
});

test('reconcile helpers: mintId takes the max over live and archived drafts', () => {
  const m = emptyModel();
  const t = (id) => makeDraft('task', id, 't');
  const next = { ...m, tasks: [t('TASK-004')], archive: [t('TASK-011')], ins: [makeDraft('in', 'IN-007', 'q')] };
  assert.equal(mintId(next, 'TASK'), 'TASK-012');
  assert.equal(mintId(next, 'IN'), 'IN-008');
  assert.equal(mintId(next, 'EPIC'), 'EPIC-01');
  assert.equal(isTerminal(withField(t('TASK-001'), 'status', 'done')), true);
  assert.equal(isTerminal(withField(t('TASK-001'), 'status', 'open')), false);
});
