// migrate --write / --dry-run on the two synthetic v1 fixtures.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fixture, tempCopy } from './_helpers.mjs';
import { proma, listFiles, readFile, backupOf } from './migrate-support.mjs';
import { loadProject } from '../../cli/lib/project.mjs';
import { checkProject } from '../../cli/lib/check/index.mjs';
import { renderViews } from '../../cli/lib/render.mjs';
import { treeDigest } from '../../cli/lib/migrate/apply.mjs';
import { parseLogLine } from '../../cli/lib/spec.mjs';

const cleanups = [];
after(() => cleanups.forEach((c) => c()));

async function migrated(name) {
  const tmp = tempCopy(fixture(name));
  cleanups.push(tmp.cleanup);
  const before = treeDigest(join(tmp.dir, 'proma'));
  const run = await proma(['migrate', '--write'], tmp.dir);
  return { dir: tmp.dir, before, run, model: loadProject(tmp.dir) };
}

const clean = await migrated('v1-clean');
const drifty = await migrated('v1-drifty');

const rec = (doc, id) => doc.records.find((r) => r.id === id);
const val = (doc, id, key) => rec(doc, id)?.values[key];

for (const [name, m, warnings] of [
  ['v1-clean', clean, []],
  ['v1-drifty', drifty, ['blocked-mismatch', 'blocked-mismatch', 'unmigrated-content']],
]) {
  test(`${name}: --write exits 0 and check reports zero errors`, () => {
    assert.equal(m.run.code, 0, m.run.out + m.run.err);
    const result = checkProject(m.model);
    assert.deepEqual(result.findings.filter((f) => f.severity === 'error'), []);
    assert.deepEqual(result.findings.map((f) => f.rule).sort(), [...warnings].sort());
  });

  test(`${name}: the backup is byte-identical to the original proma/ tree`, () => {
    const backups = readdirSync(join(m.dir, 'proma')).filter((n) => n.startsWith('.v1-backup-'));
    assert.deepEqual(backups, ['.v1-backup-2026-12-02']);
    const copy = treeDigest(join(m.dir, 'proma', backups[0]));
    assert.deepEqual([...copy].sort(), [...m.before].sort());
  });

  test(`${name}: the views are fresh and every LOG line follows the grammar`, () => {
    const fresh = renderViews(m.model);
    assert.equal(m.model.views.todo.text, fresh.todo);
    assert.equal(m.model.views.progress.text, fresh.progress);
    assert.ok(m.model.log.lines.length > 5);
    assert.deepEqual(m.model.log.lines.filter((l) => l.parsed === null), []);
    assert.match(m.model.log.lines.at(-1).text, /^- 2026-12-02 \[unknown\] - migrated — migrated from protocol 1\.x to 2\.0/);
  });

  test(`${name}: a second run is a no-op`, async () => {
    const digest = (dir) => JSON.stringify([...treeDigest(join(dir, 'proma'))]);
    const before = digest(m.dir);
    const again = await proma(['migrate', '--write'], m.dir);
    assert.equal(again.code, 0);
    assert.match(again.out, /already protocol 2\.x/);
    assert.equal(digest(m.dir), before);
    const dry = await proma(['migrate'], m.dir);
    assert.match(dry.out, /already protocol 2\.x/);
    assert.equal(digest(m.dir), before);
  });

  test(`${name}: vendored PROTOCOL.md, AGENTS.md block and CLAUDE.md import are in place`, () => {
    assert.equal(m.model.protocol.version, '2.0');
    assert.equal(m.model.agentsMd.blockVersion, '2');
    assert.match(readFile(m.dir, 'CLAUDE.md'), /^@AGENTS\.md$/m);
    assert.doesNotMatch(readFile(m.dir, 'CLAUDE.md'), /PROMA:START/);
    assert.ok(backupOf(m.dir, 'CLAUDE.md'), 'original CLAUDE.md is kept under proma/.backup/');
    assert.match(readFile(m.dir, '.gitattributes'), /proma\/LOG\.md merge=union/);
  });
}

test('dry run writes nothing except proma/MIGRATION-REPORT.md', async () => {
  for (const name of ['v1-clean', 'v1-drifty']) {
    const tmp = tempCopy(fixture(name));
    cleanups.push(tmp.cleanup);
    const before = new Map(listFiles(tmp.dir).map((f) => [f, readFileSync(join(tmp.dir, f)).toString('hex')]));
    const r = await proma(['migrate', '--dry-run'], tmp.dir);
    assert.equal(r.code, 0, r.err);
    const after = listFiles(tmp.dir);
    assert.deepEqual(after.filter((f) => !before.has(f)), ['proma/MIGRATION-REPORT.md']);
    for (const [f, hex] of before) assert.equal(readFileSync(join(tmp.dir, f)).toString('hex'), hex, f);
    const report = readFile(tmp.dir, 'proma/MIGRATION-REPORT.md');
    for (const h of ['## Mapped', '## Moved to note', '## Unmigrated', '## Dropped', '## Warnings', '## Check after migration']) {
      assert.ok(report.includes(h), h);
    }
    assert.match(r.out, /dry run/);
  }
});

test('the default mode is the dry run', async () => {
  const tmp = tempCopy(fixture('v1-clean'));
  cleanups.push(tmp.cleanup);
  const r = await proma(['migrate'], tmp.dir);
  assert.equal(r.code, 0);
  assert.equal(existsSync(join(tmp.dir, 'proma', 'PROTOCOL.md')), false);
});

test('v1-drifty: INBOX.md keeps its CRLF and BOM; other files stay LF; new files are LF', () => {
  const inbox = readFileSync(join(drifty.dir, 'proma', 'INBOX.md'));
  assert.deepEqual([...inbox.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  const text = inbox.toString('utf8');
  assert.equal((text.match(/\r\n/g) ?? []).length, text.split('\n').length - 1);
  for (const f of ['BACKLOG.md', 'ROADMAP.md', 'STATE.md', 'LOG.md', 'EXTENSIONS.md', 'PROTOCOL.md']) {
    assert.equal(readFileSync(join(drifty.dir, 'proma', f)).includes(13), false, f);
  }
});

test('Appendix B tasks: status token plus note, P-codes, epics, started, stale, completed', () => {
  const b = drifty.model.backlog;
  assert.equal(val(b, 'TASK-014', 'status'), 'done');
  assert.equal(val(b, 'TASK-014', 'note'), 'v1 status: done (shipped v2)');
  assert.equal(val(b, 'TASK-014', 'closed'), '2026-11-14');
  assert.equal(val(b, 'TASK-015', 'status'), 'done');
  assert.match(val(b, 'TASK-015', 'note'), /v1 status: 🏆 done/);
  assert.equal(val(b, 'TASK-015', 'opened'), '2026-11-05');
  assert.equal(val(b, 'TASK-016', 'opened'), '2026-11-06');
  assert.equal(val(b, 'TASK-017', 'status'), 'in_progress');
  assert.equal(val(b, 'TASK-017', 'flag'), 'yellow');
  assert.match(val(b, 'TASK-017', 'note'), /v1 started: 2026-11-10/);
  assert.equal(val(b, 'TASK-019', 'blocked_by'), 'none');
  assert.match(val(b, 'TASK-019', 'note'), /\(empty — TASK-018 done\)/);
  assert.equal(val(b, 'TASK-020', 'status'), 'blocked');
  assert.equal(val(b, 'TASK-020', 'blocked_by'), 'IN-007');
  assert.equal(val(b, 'TASK-022', 'priority'), 'normal');
  assert.match(val(b, 'TASK-022', 'note'), /spawned from TASK-015/);
  assert.equal(val(b, 'TASK-026', 'blocked_by'), 'TASK-029');
  assert.equal(val(b, 'TASK-021', 'opened'), '2026-11-18');
  assert.equal(val(b, 'TASK-027', 'outcome'), undefined);
});

test('Appendix B: STATE keeps the last duplicate, logs the others, moves the current task start', () => {
  const fm = drifty.model.state.frontmatter.values;
  assert.deepEqual(
    { protocol: fm.protocol, current_epic: fm.current_epic, current_task: fm.current_task, task_started: fm.task_started, last_tick: fm.last_tick, tick_count: fm.tick_count, last_agent: fm.last_agent },
    { protocol: '2.0', current_epic: 'EPIC-02', current_task: 'TASK-021', task_started: '2026-11-28', last_tick: '2026-11-03', tick_count: '7', last_agent: 'unknown' },
  );
  const log = readFile(drifty.dir, 'proma/LOG.md');
  assert.match(log, /STATE last_completed: TASK-018 — Uplink retry with jittered backoff/);
  assert.match(log, /STATE last_completed: TASK-016 — Storm-gust event detector/);
  assert.match(log, /STATE state: active/);
  assert.match(log, /STATE session_start: 2026-12-01/);
  assert.match(readFile(drifty.dir, 'proma/STATE.md'), /## Unmigrated[\s\S]*station_sync/);
  assert.deepEqual(drifty.model.state.flags.entries.map((e) => `${e.color}:${e.id}`), ['red:IN-006', 'yellow:IN-007', 'yellow:TASK-017']);
});

test('Appendix B inbox: status, gates, Blocking split, inline Answer, placeholders, sign-off shape', () => {
  const i = drifty.model.inbox;
  assert.equal(val(i, 'IN-006', 'status'), 'open');
  assert.equal(val(i, 'IN-006', 'flag'), 'red');
  assert.equal(val(i, 'IN-006', 'gate'), 'resource');
  assert.equal(val(i, 'IN-007', 'gate'), 'decision');
  assert.equal(val(i, 'IN-007', 'flag'), 'yellow');
  assert.equal(val(i, 'IN-007', 'affects'), 'ADR-003, TASK-020, TASK-021, EPIC-02');
  assert.equal(val(drifty.model.backlog, 'TASK-021', 'blocked_by'), 'IN-007');
  assert.equal(val(i, 'IN-008', 'gate'), 'methodology');
  assert.equal(val(i, 'IN-008', 'status'), 'answered');
  assert.equal(val(i, 'IN-009', 'gate'), 'info');
  assert.equal(val(i, 'IN-009', 'status'), 'resolved');
  assert.equal(val(i, 'IN-009', 'closed'), '2026-11-22');
  const answer = rec(i, 'IN-009').parts.Answer.text;
  assert.match(answer, /^<!-- answer below this line -->\nYes, headland names are fine\./);
  assert.doesNotMatch(readFile(drifty.dir, 'proma/INBOX.md'), /Human fills in here|Fill in your answer here|\*\*Answer:\*\*/);
  assert.equal(val(i, 'IN-010', 'gate'), 'decision');
  assert.match(rec(i, 'IN-010').parts.Question.text, /^\*\*Request:\*\* All exit criteria for EPIC-03/);
  assert.match(rec(i, 'IN-011').parts.Question.text, /\*\*File:\*\* proma\/decisions\/ADR-003/);
});

test('Appendix B epics: active to open, deferred and closed epics, pending_closure back to open, extensions', () => {
  const r = drifty.model.roadmap;
  assert.equal(val(r, 'EPIC-02', 'status'), 'open');
  assert.equal(val(r, 'EPIC-02', 'opened'), '2026-10-12');
  assert.equal(val(r, 'EPIC-01', 'status'), 'closed');
  assert.equal(val(r, 'EPIC-01', 'closed'), '2026-10-12');
  assert.equal(val(r, 'EPIC-03', 'status'), 'open');
  assert.match(val(r, 'EPIC-03', 'note'), /v1 status pending_closure, reopened: 5 task\(s\) not done/);
  assert.match(val(r, 'EPIC-03', 'note'), /v1 blocked_by: EPIC-01/);
  assert.match(rec(r, 'EPIC-02').parts['Exit criteria'].text, /^- \[x\] Firmware v2 flashed to all four stations/);
  assert.equal(r.sections.length, 0);
  const ext = drifty.model.extensions.entries;
  assert.deepEqual(ext.map((e) => [e.prefix, e.file, e.pattern]), [['EXP', 'experiments/', 'EXP-\\d{3}']]);
  const made = drifty.model.archive.flatMap((a) => a.doc.records).find((x) => x.id === 'IN-012');
  assert.equal(made.values.gate, 'signoff');
  assert.equal(val(r, 'EPIC-01', 'signoff'), 'IN-012');
});

test('Appendix B files: decisions/INDEX.md and archive indexes are dropped, content preserved', () => {
  for (const gone of ['proma/decisions/INDEX.md', 'proma/archive/README.md', 'proma/archive/2026-10-15.md', 'proma/archive/2026-11-03.md']) {
    assert.equal(existsSync(join(drifty.dir, gone)), false, gone);
  }
  assert.deepEqual(drifty.model.archive.map((a) => a.file), ['proma/archive/2026-09.md', 'proma/archive/2026-10.md', 'proma/archive/2026-11.md']);
  const adrs = drifty.model.adrs.map((a) => a.doc.records[0]);
  assert.deepEqual(adrs.map((a) => [a.id, a.values.status, a.values.opened]), [['ADR-001', 'accepted', '2026-10-02'], ['ADR-002', 'accepted', '2026-11-14'], ['ADR-003', 'proposed', '2026-11-30']]);
  assert.equal(adrs[1].values.note, 'v1 status: accepted (revisit in Q1)');
  assert.equal(adrs[2].values.affects, 'TASK-020, IN-007, IN-011');
  assert.ok(Object.hasOwn(adrs[0].parts, 'Rationale') && Object.hasOwn(adrs[0].parts, 'Alternatives Considered'));
  assert.equal(existsSync(join(drifty.dir, 'proma', 'experiments', 'EXP-001-sensor-drift.md')), true);
});

test('v1-clean: pipe-separated Blocking, answered and resolved items, placeholders', () => {
  const i = clean.model.inbox;
  assert.equal(val(i, 'IN-004', 'affects'), 'EPIC-02, TASK-001, TASK-010');
  assert.equal(val(i, 'IN-003', 'status'), 'answered');
  assert.equal(val(i, 'IN-002', 'status'), 'resolved');
  assert.equal(val(i, 'IN-004', 'gate'), 'resource');
  assert.equal(val(i, 'IN-003', 'gate'), 'decision');
  assert.equal(rec(i, 'IN-005').parts.Answer.text, '<!-- answer below this line -->');
  assert.equal(val(clean.model.backlog, 'TASK-010', 'blocked_by'), 'IN-004');
  assert.equal(clean.model.state.frontmatter.values.task_started, '2026-12-01');
  assert.equal(clean.model.extensions.entries.length, 0);
});

test('hand-edited v1 block lines are kept in AGENTS.md; the prose around the block stays in CLAUDE.md', () => {
  const agents = readFile(drifty.dir, 'AGENTS.md');
  assert.match(agents, /## ProMa v1 local rules/);
  assert.match(agents, /Log every EXP run/);
  assert.match(agents, /at 5 days/);
  const claudeMd = readFile(drifty.dir, 'CLAUDE.md');
  assert.match(claudeMd, /Calibration experiments are tracked as EXP items/);
  assert.match(claudeMd, /Ask Mara before touching/);
  assert.doesNotMatch(readFile(clean.dir, 'AGENTS.md'), /local rules/);
});

test('every logged v1 history line is parseable and dated', () => {
  const lines = readFile(drifty.dir, 'proma/LOG.md').split('\n').filter((l) => l.startsWith('- '));
  assert.ok(lines.length > 40);
  for (const l of lines) assert.ok(parseLogLine(l), l);
});

test('a migrated project ticks a week later and stays free of check errors', async () => {
  for (const name of ['v1-clean', 'v1-drifty']) {
    const tmp = tempCopy(fixture(name));
    cleanups.push(tmp.cleanup);
    assert.equal((await proma(['migrate', '--write'], tmp.dir)).code, 0);
    const tick = await proma(['tick', '--agent', 'claude-code/opus-5.5'], tmp.dir, { PROMA_TODAY: '2026-12-10' });
    assert.equal(tick.code, 0, tick.out + tick.err);
    const check = checkProject(loadProject(tmp.dir));
    assert.deepEqual(check.findings.filter((f) => f.severity === 'error'), [], name);
    assert.equal(loadProject(tmp.dir).state.frontmatter.values.last_tick, '2026-12-10');
  }
});
