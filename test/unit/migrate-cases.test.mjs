// Synthetic v1 projects covering the awkward corners of Appendix B.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { makeV1, proma, missingItems, readFile, listFiles, backupOf } from './migrate-support.mjs';
import { tempDir } from './_helpers.mjs';
import { loadProject } from '../../cli/lib/project.mjs';
import { checkProject } from '../../cli/lib/check/index.mjs';

const cleanups = [];
after(() => cleanups.forEach((c) => c()));

/** Migrate a synthetic project; returns { dir, model, res, check, lost } (lost = lossless violations). */
async function migrate(overrides, args = ['migrate', '--write'], env = {}) {
  const v1 = makeV1(overrides);
  const orig = tempDir();
  cpSync(v1.dir, orig.dir, { recursive: true });
  cleanups.push(v1.cleanup, orig.cleanup);
  const res = await proma(args, v1.dir, env);
  const model = loadProject(v1.dir);
  return { dir: v1.dir, model, res, check: checkProject(model), lost: missingItems(orig.dir, v1.dir) };
}

const rec = (doc, id) => doc.records.find((r) => r.id === id);
const errors = (m) => m.check.findings.filter((f) => f.severity === 'error');
const rules = (m) => m.check.findings.map((f) => f.rule);

test('the base project migrates cleanly with no warnings', async () => {
  const m = await migrate({});
  assert.equal(m.res.code, 0, m.res.out + m.res.err);
  assert.deepEqual(m.check.findings, []);
  assert.deepEqual(m.lost, []);
  assert.equal(rec(m.model.backlog, 'TASK-001').values.blocked_by, 'none');
});

test('missing ROADMAP, BACKLOG and INBOX are created from the templates', async () => {
  const m = await migrate({ 'proma/ROADMAP.md': null, 'proma/BACKLOG.md': null, 'proma/INBOX.md': null });
  assert.equal(m.res.code, 0, m.res.out + m.res.err);
  assert.deepEqual(errors(m), []);
  assert.equal(m.model.backlog.records.length, 0);
  assert.match(readFile(m.dir, 'proma/INBOX.md'), /^# INBOX — Demo/);
});

test('tasks without a usable epic get EPIC-01 plus an IN that asks the human', async () => {
  const backlog = '## Active\n\n### TASK-001 — A\n- **status:** open\n- **priority:** P1\n- **created:** 2026-11-02\n\n### TASK-002 — B\n- **status:** open\n- **epic:** EPIC-09\n- **created:** 2026-11-02\n';
  const m = await migrate({ 'proma/BACKLOG.md': backlog });
  assert.deepEqual(errors(m), []);
  assert.deepEqual(m.lost, []);
  const t1 = rec(m.model.backlog, 'TASK-001');
  assert.equal(t1.values.epic, 'EPIC-01');
  assert.equal(t1.values.priority, 'high');
  assert.match(t1.values.note, /epic unknown \(v1: missing\)/);
  assert.match(rec(m.model.backlog, 'TASK-002').values.note, /epic unknown \(v1: EPIC-09\)/);
  const ask = rec(m.model.inbox, 'IN-001');
  assert.equal(ask.values.status, 'open');
  assert.equal(ask.values.affects, 'EPIC-01, TASK-001, TASK-002');
});

test('with no epics at all a placeholder EPIC-01 is created', async () => {
  const m = await migrate({ 'proma/ROADMAP.md': '# ROADMAP\n' });
  assert.deepEqual(errors(m), []);
  assert.equal(rec(m.model.roadmap, 'EPIC-01').title, 'Migrated work (epic unknown)');
  assert.equal(m.model.state.frontmatter.values.current_epic, 'EPIC-01');
});

test('unknown and odd statuses: free text falls back to open with a warning, blocked without a blocker opens', async () => {
  const backlog = [
    '## Active', '',
    '### TASK-001 — A', '- **status:** wibble (see notes)', '- **epic:** EPIC-01', '- **created:** 2026-11-02', '',
    '### TASK-002 — B', '- **status:** blocked (waiting for the vendor)', '- **epic:** EPIC-01', '- **created:** 2026-11-02', '',
    '### TASK-003 — C', '- **status:** blocked (TASK-001)', '- **blocked_by:** (none)', '- **epic:** EPIC-01', '- **created:** 2026-11-02',
    '- **completed:** 2026-11-20', '- **owner:** sam', '', 'Free body line.',
  ].join('\n');
  const m = await migrate({ 'proma/BACKLOG.md': backlog });
  assert.deepEqual(errors(m), []);
  assert.deepEqual(m.lost, []);
  const b = m.model.backlog;
  assert.equal(rec(b, 'TASK-001').values.status, 'open');
  assert.match(rec(b, 'TASK-001').values.note, /v1 status: wibble \(see notes\)/);
  assert.equal(rec(b, 'TASK-002').values.status, 'open');
  assert.match(rec(b, 'TASK-002').values.note, /no blocking record is named/);
  assert.equal(rec(b, 'TASK-003').values.status, 'blocked');
  assert.equal(rec(b, 'TASK-003').values.blocked_by, 'TASK-001');
  assert.match(rec(b, 'TASK-003').values.note, /v1 completed: 2026-11-20/);
  assert.match(rec(b, 'TASK-003').values.note, /owner: sam/);
  assert.equal(rec(b, 'TASK-003').body, 'Free body line.');
  assert.equal(rec(b, 'TASK-003').values.closed, undefined);
});

test('blocked_by: EPIC ids, unknown ids and prose move to the note; terminal tasks get closed dates', async () => {
  const backlog = [
    '### TASK-001 — A', '- **status:** done', '- **epic:** EPIC-01', '- **created:** 2026-11-02', '',
    '### TASK-002 — B', '- **status:** open', '- **epic:** EPIC-01', '- **created:** 2026-11-02',
    '- **blocked_by:** TASK-001, EPIC-01, TASK-099 and some prose', '',
    '### TASK-003 — C', '- **status:** cancelled', '- **epic:** EPIC-01', '- **created:** 2026-11-02',
  ].join('\n');
  const state = '# STATE — Demo\n- **last_tick:** 2026-12-01\n\n## Progress Log\n- 2026-11-25: Closed TASK-001\n';
  const m = await migrate({ 'proma/BACKLOG.md': backlog, 'proma/STATE.md': state });
  assert.deepEqual(errors(m), []);
  assert.deepEqual(m.lost, []);
  const b = m.model.backlog;
  assert.equal(rec(b, 'TASK-002').values.blocked_by, 'TASK-001');
  assert.match(rec(b, 'TASK-002').values.note, /v1 blocked_by: TASK-001, EPIC-01, TASK-099 and some prose/);
  assert.match(rec(b, 'TASK-002').values.note, /\(no such record\): TASK-099/);
  assert.equal(rec(b, 'TASK-001').values.closed, '2026-11-25');
  assert.equal(rec(b, 'TASK-003').values.closed, '2026-12-01');
});

test('duplicate IDs: the first record stays, the second is kept verbatim under ## Unmigrated', async () => {
  const backlog = '### TASK-001 — First\n- **status:** open\n- **epic:** EPIC-01\n- **created:** 2026-11-02\n\n### TASK-001 — Second copy\n- **status:** open\n- **epic:** EPIC-01\n- **created:** 2026-11-03\n\n### EXP-001 — not a task\n- **status:** open\n';
  const m = await migrate({ 'proma/BACKLOG.md': backlog });
  assert.deepEqual(errors(m), []);
  assert.deepEqual(m.lost, []);
  assert.equal(m.model.backlog.records.filter((r) => r.id === 'TASK-001').length, 1);
  assert.equal(m.model.backlog.sections.length, 1);
  assert.match(readFile(m.dir, 'proma/BACKLOG.md'), /Second copy/);
  assert.match(readFile(m.dir, 'proma/BACKLOG.md'), /EXP-001 — not a task/);
  assert.ok(rules(m).includes('unmigrated-content'));
});

test('IDs that do not match the v2 pattern are kept verbatim, never renamed', async () => {
  const backlog = '### TASK-1 — Short id\n- **status:** open\n- **epic:** EPIC-01\n- **created:** 2026-11-02\n';
  const m = await migrate({ 'proma/BACKLOG.md': backlog });
  assert.deepEqual(errors(m), []);
  assert.deepEqual(m.lost, []);
  assert.equal(m.model.backlog.records.length, 0);
  assert.match(readFile(m.dir, 'proma/BACKLOG.md'), /TASK-1 — Short id/);
});

test('inbox: answered without an answer reopens, unknown status warns, signoff-shaped epics close through a reconstructed IN', async () => {
  const inbox = [
    '## Open', '',
    '### IN-001 — Needs answer', '- **Status:** answered', '- **Gate type:** wibble', '- **Date opened:** 2026-11-05', '- **Blocking:** session', '- **Informs:** EPIC-01, EXP-001', '',
    '#### Question', 'What now?', '', '#### Answer', '<!-- Human fills in here -->', '',
    '### IN-002 — Odd status', '- **Status:** parked', '- **Type:** review', '- **Opened:** 2026-11-06', '',
    '**Request:** please look', '**Answer:** looks fine', '',
  ].join('\n');
  const roadmap = '# R\n\n### EPIC-01 — Core\n- **status:** closed\n- **created:** 2026-11-01\n- **closed:** 2026-11-20\n- **exit_criteria:** (empty)\n';
  const m = await migrate({ 'proma/INBOX.md': inbox, 'proma/ROADMAP.md': roadmap, 'proma/BACKLOG.md': '# B\n' });
  assert.deepEqual(errors(m), []);
  assert.deepEqual(m.lost, []);
  const i1 = rec(m.model.inbox, 'IN-001');
  assert.equal(i1.values.status, 'open');
  assert.equal(i1.values.gate, 'decision');
  assert.match(i1.values.note, /v1 gate: wibble/);
  assert.match(i1.values.note, /v1 blocking: session/);
  assert.match(i1.values.note, /v1 informs: EPIC-01, EXP-001/);
  assert.equal(i1.values.affects, 'EPIC-01');
  const i2 = rec(m.model.inbox, 'IN-002');
  assert.equal(i2.values.status, 'open');
  assert.equal(i2.values.gate, 'review');
  assert.match(i2.parts.Answer.text, /looks fine/);
  assert.match(rec(m.model.roadmap, 'EPIC-01').parts['Exit criteria'].text, /no exit criteria recorded/);
  const made = m.model.archive.flatMap((a) => a.doc.records).find((r) => r.values.gate === 'signoff');
  assert.equal(made.values.affects, 'EPIC-01');
  assert.equal(rec(m.model.roadmap, 'EPIC-01').values.signoff, made.id);
});

test('a pending_closure epic with finished tasks and a sign-off item stays pending_closure', async () => {
  const roadmap = '### EPIC-01 — Core\n- **status:** pending_closure\n- **created:** 2026-11-01\n- **exit_criteria:**\n  - [x] done\n';
  const backlog = '### TASK-001 — A\n- **status:** done\n- **epic:** EPIC-01\n- **created:** 2026-11-02\n- **completed:** 2026-11-03\n';
  const inbox = '### IN-001 — Sign-off: close EPIC-01\n- **Status:** pending\n- **Type:** decision\n- **Opened:** 2026-11-06\n- **Affects:** EPIC-01\n\n**Request:** please confirm\n';
  const m = await migrate({ 'proma/ROADMAP.md': roadmap, 'proma/BACKLOG.md': backlog, 'proma/INBOX.md': inbox });
  assert.deepEqual(errors(m), []);
  assert.deepEqual(m.lost, []);
  const epic = rec(m.model.roadmap, 'EPIC-01');
  assert.equal(epic.values.status, 'pending_closure');
  assert.equal(epic.values.signoff, 'IN-001');
  const sign = rec(m.model.inbox, 'IN-001');
  assert.equal(sign.values.gate, 'signoff');
  assert.match(sign.values.note, /v1 gate: decision/);
});

test('a pending_closure epic without any sign-off item returns to open with a note', async () => {
  const roadmap = '### EPIC-01 — Core\n- **status:** pending_closure\n- **created:** 2026-11-01\n- **exit_criteria:**\n  - [x] done\n';
  const m = await migrate({ 'proma/ROADMAP.md': roadmap, 'proma/BACKLOG.md': '# B\n' });
  assert.deepEqual(errors(m), []);
  const epic = rec(m.model.roadmap, 'EPIC-01');
  assert.equal(epic.values.status, 'open');
  assert.match(epic.values.note, /no sign-off item names it/);
});

test('STATE: dated and undated history, duplicate keys, bad pointers and flags without records', async () => {
  const state = [
    '# STATE — Demo', '',
    '- **current_epic:** EPIC-77 — gone', '- **current_task:** TASK-001 — done already', '- **task_started:** 2026-11-02 (resumed)',
    '- **last_tick:** 2026-11-01', '- **last_tick:** 2026-12-01', '- **tick_count:** 5 ticks', '- **mood:** fine', '', 'loose prose line', '',
    '## Open Flags', '- 🔴 IN-404 — nothing like it', '- see the board', '',
    '## Boot Log', '- Status: working', '', '## Notes', 'keep me', '',
  ].join('\n');
  const backlog = '### TASK-001 — A\n- **status:** done\n- **epic:** EPIC-01\n- **created:** 2026-11-02\n- **completed:** 2026-11-03\n';
  const m = await migrate({ 'proma/STATE.md': state, 'proma/BACKLOG.md': backlog });
  assert.deepEqual(errors(m), []);
  assert.deepEqual(m.lost, []);
  const fm = m.model.state.frontmatter.values;
  assert.deepEqual([fm.current_epic, fm.current_task, fm.task_started, fm.last_tick, fm.tick_count], ['EPIC-01', 'none', 'none', '2026-12-01', '5']);
  const log = readFile(m.dir, 'proma/LOG.md');
  assert.match(log, /STATE duplicate key last_tick \(earlier value\): 2026-11-01/);
  assert.match(log, /STATE current_task TASK-001 is not a live, unfinished task/);
  assert.match(log, /STATE flag \(red\) names no record: IN-404 — nothing like it/);
  const state2 = readFile(m.dir, 'proma/STATE.md');
  assert.match(state2, /[*][*]mood:[*][*] fine/);
  assert.match(state2, /loose prose line/);
  assert.match(state2, /see the board/);
  assert.match(state2, /## Notes|keep me/);
  assert.deepEqual(m.model.state.flags.entries, []);
});

test('STATE without a last_tick uses the newest history date; with none, today', async () => {
  const a = await migrate({ 'proma/STATE.md': '# STATE — Demo\n\n## Progress Log\n- 2026-10-01: a\n- 2026-10-09: b\n' });
  assert.equal(a.model.state.frontmatter.values.last_tick, '2026-10-09');
  const b = await migrate({ 'proma/STATE.md': '# STATE — Demo\n- **tick_count:** 1\n' });
  assert.equal(b.model.state.frontmatter.values.last_tick, '2026-12-02');
});

test('flags: resolved (struck-through) flags go to the LOG, active ones to ## Flags', async () => {
  const state = '# STATE — Demo\n- **last_tick:** 2026-12-01\n\n## Open Flags\n\n### Red\n- IN-001 — still open\n- ~~🟡 TASK-001 — old~~ **resolved**\n';
  const inbox = '### IN-001 — Q\n- **Status:** pending\n- **Type:** decision\n- **Opened:** 2026-11-06\n';
  const m = await migrate({ 'proma/STATE.md': state, 'proma/INBOX.md': inbox });
  assert.deepEqual(errors(m), []);
  assert.deepEqual(m.lost, []);
  assert.deepEqual(m.model.state.flags.entries.map((e) => `${e.color}:${e.id}`), ['red:IN-001']);
  assert.match(readFile(m.dir, 'proma/LOG.md'), /Open Flags: ~~🟡 TASK-001 — old~~ \*\*resolved\*\*/);
});

test('ADRs: no heading, superseded without successor, missing sections, index rows, non-ADR files', async () => {
  const files = {
    'proma/decisions/ADR-001-first.md': '# ADR-001 — First\n\n- **date:** 2026-11-01\n- **status:** superseded\n- **affects:** EPIC-01, EPIC-77\n\nSome preface.\n\n## Context\nWhy.\n\n### Detail\nMore.\n',
    'proma/decisions/ADR-002-second.md': '# ADR-002 — Second\n- **date:** soon\n- **status:** superseded by ADR-003\n\n## Decision\nDo it.\n',
    'proma/decisions/ADR-003-third.md': '- **status:** approved\n\n## Context\nx\n## Decision\ny\n## Consequences\nz\n',
    'proma/decisions/README.md': 'Not an ADR at all.\n',
    'proma/decisions/INDEX.md': '# Index\n\nSee below.\n\n| ID | Date | Title | Status | Related |\n|---|---|---|---|---|\n| ADR-001 | 2026-11-02 | First (renamed) | accepted | EPIC-01, EXP-004 |\n| ADR-009 | 2026-11-09 | Ghost | accepted | none |\n',
  };
  const m = await migrate(files);
  assert.deepEqual(errors(m), []);
  assert.deepEqual(m.lost, []);
  const adr = (id) => m.model.adrs.map((a) => a.doc.records[0]).find((r) => r.id === id);
  assert.equal(adr('ADR-001').values.status, 'accepted');
  assert.match(adr('ADR-001').values.note, /names no successor ADR|v1 status: superseded/);
  assert.match(adr('ADR-001').values.note, /v1 affects: EPIC-01, EPIC-77|no such record\): EPIC-77/);
  assert.match(adr('ADR-001').values.note, /INDEX date: 2026-11-02/);
  assert.match(adr('ADR-001').values.note, /INDEX related: EPIC-01, EXP-004/);
  assert.match(adr('ADR-001').parts.Context.text, /##### Detail/);
  assert.equal(adr('ADR-002').values.superseded_by, 'ADR-003');
  assert.equal(adr('ADR-002').values.status, 'superseded');
  assert.equal(adr('ADR-002').values.opened, '2026-12-01');
  assert.match(adr('ADR-002').parts.Context.text, /not recorded in v1/);
  assert.equal(adr('ADR-003').values.status, 'accepted');
  assert.equal(adr('ADR-003').title, 'third');
  assert.equal(existsSync(join(m.dir, 'proma/unmigrated/decisions-README.md')), true);
  assert.equal(existsSync(join(m.dir, 'proma/decisions/README.md')), false);
  assert.match(readFile(m.dir, 'proma/LOG.md'), /decisions\/INDEX\.md row: ADR-009 \| 2026-11-09 \| Ghost/);
});

test('archive: tables, full records, non-terminal records, README-only rows and odd rows', async () => {
  const files = {
    'proma/archive/2026-10-30.md': [
      '# Archive — 2026-10-30', '', '## Archived Tasks', '| ID | Title | Epic | Completed | Owner |', '|---|---|---|---|---|',
      '| TASK-050 | Old one | EPIC-01 | 2026-10-20 | sam |', '| EPIC-09 | Odd row | - | - | - |', '',
      '### TASK-051 — Full record', '- **status:** done', '- **epic:** EPIC-01', '- **created:** 2026-10-01', '', '### TASK-052 — Still open', '- **status:** open', '- **epic:** EPIC-01', '- **created:** 2026-10-02', '',
      'Stray prose.',
    ].join('\n'),
    'proma/archive/README.md': '# Archive Index\n\n| Item ID | Type | Title | Archived On | From Epic |\n|---|---|---|---|---|\n| TASK-050 | task | Old one | 2026-10-30 | EPIC-01 |\n| IN-040 | inbox | Lost question | 2026-10-30 | EPIC-01 |\n',
  };
  const m = await migrate(files);
  assert.deepEqual(errors(m), []);
  assert.deepEqual(m.lost, []);
  const archived = m.model.archive.flatMap((a) => a.doc.records);
  assert.deepEqual(archived.map((r) => r.id).sort(), ['IN-040', 'TASK-050', 'TASK-051']);
  assert.equal(rec(m.model.backlog, 'TASK-052').values.status, 'open');
  assert.match(archived.find((r) => r.id === 'TASK-050').values.note, /archive owner: sam/);
  assert.equal(archived.find((r) => r.id === 'IN-040').values.status, 'resolved');
  const log = readFile(m.dir, 'proma/LOG.md');
  assert.match(log, /archive\/2026-10-30\.md row: EPIC-09 \| Odd row/);
  assert.match(readFile(m.dir, 'proma/BACKLOG.md'), /Stray prose\./);
});

test('extensions: usable and unusable Local Extensions records', async () => {
  const roadmap = '# R\n\n### EPIC-01 — Core\n- **status:** active\n- **created:** 2026-11-01\n\n## Local Extensions\n\nHouse notes.\n\n### OBS — Observations\n- **location:** `proma/obs/`\n- **id pattern:** `OBS-\\d{3}` (grep first)\n- **meaning:** field notes\n\n### BAD — Broken\n- **meaning:** no location\n\n### TASK — Core prefix\n- **location:** `proma/x/`\n';
  const m = await migrate({ 'proma/ROADMAP.md': roadmap });
  assert.deepEqual(errors(m), []);
  assert.deepEqual(m.lost, []);
  assert.deepEqual(m.model.extensions.entries.map((e) => [e.prefix, e.file, e.pattern, e.note]), [['OBS', 'obs/', 'OBS-\\d{3}', 'field notes']]);
  const road = readFile(m.dir, 'proma/ROADMAP.md');
  assert.match(road, /BAD — Broken/);
  assert.doesNotMatch(road, /^## Local Extensions/m);
  assert.match(readFile(m.dir, 'proma/EXTENSIONS.md'), /House notes\./);
});

test('instructions: AGENTS.md with a v1 block is replaced, an edited v2 block yields AGENTS.md.proma-new', async () => {
  const v1block = '<!-- PROMA:START -->\n## ProMa — Project Management Protocol\n**You are the Project Manager for Demo.** extra rule\n<!-- PROMA:END -->\n';
  const a = await migrate({ 'AGENTS.md': `# Agents\n\n${v1block}\nUser text.\n` });
  assert.equal(a.model.agentsMd.blockVersion, '2');
  assert.match(readFile(a.dir, 'AGENTS.md'), /User text\./);
  assert.match(readFile(a.dir, 'AGENTS.md'), /ProMa v1 local rules[\s\S]*extra rule/);
  assert.ok(backupOf(a.dir, 'AGENTS.md'), 'original AGENTS.md is kept under proma/.backup/');
  const edited = '<!-- PROMA:START v2 -->\nmy own edited block\n<!-- PROMA:END -->\n';
  const b = await migrate({ 'AGENTS.md': edited, 'CLAUDE.md': `# C\n${v1block}` });
  assert.equal(b.res.code, 0, b.res.out + b.res.err);
  assert.ok(existsSync(join(b.dir, 'AGENTS.md.proma-new')));
  assert.equal(readFile(b.dir, 'AGENTS.md'), edited);
  assert.match(b.res.out, /hand-edited ProMa block/);
});

test('instructions: no CLAUDE.md means none is created unless Claude Code is in use', async () => {
  const none = await migrate({});
  assert.equal(existsSync(join(none.dir, 'CLAUDE.md')), false);
  assert.equal(none.model.agentsMd.blockVersion, '2');
  const used = await migrate({}, ['migrate', '--write'], { CLAUDECODE: '1' });
  assert.equal(readFile(used.dir, 'CLAUDE.md').trim(), '@AGENTS.md');
});

test('an existing LOG.md is kept and the migrated lines are appended', async () => {
  const m = await migrate({ 'proma/LOG.md': '# LOG — Demo\n\n- 2026-10-01 [a/b] - note — earlier\n' });
  assert.deepEqual(errors(m), []);
  const log = readFile(m.dir, 'proma/LOG.md');
  assert.match(log, /earlier/);
  assert.match(log, /migrated from protocol 1\.x to 2\.0/);
  assert.ok(log.indexOf('earlier') < log.indexOf('migrated from protocol'));
});

test('a v2-style archive file is left alone', async () => {
  const m = await migrate({ 'proma/archive/2026-10.md': '# Archive — 2026-10\n' });
  assert.equal(readFile(m.dir, 'proma/archive/2026-10.md'), '# Archive — 2026-10\n');
});

test('inbox items keep unknown fields, extra parts and a flag only while open', async () => {
  const inbox = [
    '### IN-001 — Done thing', '- **Status:** resolved', '- **Gate type:** budget', '- **Date opened:** 2026-11-01', '- **Date answered:** 2026-11-02', '- **Resolved:** 2026-11-03', '- **Flag:** 🔴', '- **Owner:** sam', '',
    '#### Question', 'Q?', '', '#### Answer', 'A.', '', '#### Notes', 'extra part', '',
  ].join('\n');
  const m = await migrate({ 'proma/INBOX.md': inbox });
  assert.deepEqual(errors(m), []);
  assert.deepEqual(m.lost, []);
  const i = rec(m.model.inbox, 'IN-001');
  assert.deepEqual([i.values.gate, i.values.answered, i.values.closed, i.values.flag], ['resource', '2026-11-02', '2026-11-03', undefined]);
  assert.match(i.values.note, /Owner: sam/);
  assert.equal(i.parts.Notes.text, 'extra part');
});

test('planMigration never writes under the project root', async () => {
  const { planMigration } = await import('../../cli/lib/migrate/index.mjs');
  const v1 = makeV1({ 'AGENTS.md': '# A\n' });
  cleanups.push(v1.cleanup);
  const before = listFiles(v1.dir).map((f) => [f, readFile(v1.dir, f)]);
  const plan = planMigration(v1.dir, { today: '2026-12-02', agent: 'claude-code/opus-5.5' });
  assert.equal(plan.alreadyV2, false);
  assert.ok(plan.changes.some((c) => c.path === 'proma/MIGRATION-REPORT.md'));
  assert.ok(plan.changes.some((c) => c.path === 'proma/PROTOCOL.md'));
  assert.deepEqual(listFiles(v1.dir).map((f) => [f, readFile(v1.dir, f)]), before);
  assert.match(plan.changes.find((c) => c.path === 'proma/STATE.md').content, /last_agent: claude-code\/opus-5\.5/);
  mkdirSync(join(v1.dir, 'x'), { recursive: true });
  writeFileSync(join(v1.dir, 'x', 'y.txt'), 'y');
});

test('continuation lines, placeholder prose, stray headings and tables without a separator are all kept', async () => {
  const backlog = [
    '### TASK-001 — Wrapped', '- **status:** open', '- **epic:** EPIC-01', '- **created:** 2026-11-02', '- **summary:** first part', '  second part', '- **completed:** (empty — reopened)',
    '- **notes:** keep', '  - nested one', '  - nested two',
  ].join('\n');
  const roadmap = '### EPIC-01 — Core\n- **status:** active\n- **created:** 2026-11-01\n- **blocked_by:** (none — EPIC-00 dropped)\n- **exit_criteria:**\n  - [ ] one\n';
  const state = '# STATE — Demo\n# **oops:** a second heading\n- **last_tick:** 2026-12-01\n';
  const archive = '# Archive\n\n| lonely row without a separator |\n\nprose';
  const m = await migrate({ 'proma/BACKLOG.md': backlog, 'proma/ROADMAP.md': roadmap, 'proma/STATE.md': state, 'proma/archive/2026-10-30.md': archive });
  assert.deepEqual(errors(m), []);
  assert.deepEqual(m.lost, []);
  const t = rec(m.model.backlog, 'TASK-001');
  assert.equal(t.values.summary, 'first part second part');
  assert.match(t.values.note, /v1 closed: \(empty — reopened\)/);
  assert.match(t.body, /- nested one\n- nested two/);
  assert.match(rec(m.model.roadmap, 'EPIC-01').values.note, /v1 blocked_by: \(none — EPIC-00 dropped\)/);
  assert.match(readFile(m.dir, 'proma/STATE.md'), /# \*\*oops:\*\* a second heading/);
  assert.match(readFile(m.dir, 'proma/LOG.md'), /archive\/2026-10-30\.md: \| lonely row without a separator \|/);
});
