import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { planTick, isDue, findRoot } from '../../cli/lib/tick.mjs';
import { loadProject } from '../../cli/lib/project.mjs';
import { renderViews } from '../../cli/lib/render.mjs';
import { writeAll } from '../../cli/lib/fsx.mjs';
import { fixture, tempCopy, tempDir, readLf } from './_helpers.mjs';

const AGENT = 'test/agent';
const read = (dir, rel) => readLf(join(dir, ...rel.split('/')));
const write = (dir, rel, text) => writeFileSync(join(dir, ...rel.split('/')), text);

/** Copy v2-valid, apply `edit(dir)`, return { dir, cleanup }. */
function project(edit = () => {}) {
  const tmp = tempCopy(fixture('v2-valid'));
  edit(tmp.dir);
  return tmp;
}

/** Plan and apply a tick; returns the plan. */
function tick(dir, date, opts = {}) {
  const plan = planTick(loadProject(dir), date, { agent: AGENT, ...opts });
  writeAll(dir, plan.changes);
  return plan;
}

const task = (id, fields) => `### ${id} — Task ${id}\n${Object.entries({ epic: 'EPIC-02', priority: 'normal', blocked_by: 'none', opened: '2026-11-20', ...fields })
  .map(([k, v]) => `- ${k}: ${v}`).join('\n')}\n`;
const inItem = (id, fields, answer = '') => `### ${id} — Question ${id}\n${Object.entries({ gate: 'decision', affects: 'none', ...fields })
  .map(([k, v]) => `- ${k}: ${v}`).join('\n')}\n\n#### Question\nQ?\n\n#### Answer\n<!-- answer below this line -->\n${answer}\n`;

const withBacklog = (...tasks) => (dir) => write(dir, 'proma/BACKLOG.md', `# BACKLOG — Lighthouse\n\n${tasks.join('\n')}`);
const withInbox = (...items) => (dir) => write(dir, 'proma/INBOX.md', `# INBOX — Lighthouse\n\n${items.join('\n')}`);
const field = (dir, file, id, key) => {
  const m = new RegExp(`### ${id} —[^\\n]*\\n((?:- [^\\n]*\\n)+)`).exec(read(dir, file));
  return m ? (new RegExp(`^- ${key}: (.*)$`, 'm').exec(m[1]) ?? [])[1] : undefined;
};

test('not due on the day of the last tick: no changes', () => {
  const plan = planTick(loadProject(fixture('v2-valid')), '2026-12-02', { agent: AGENT });
  assert.equal(plan.due, false);
  assert.deepEqual(plan.changes, []);
  assert.match(plan.summary, /not due/);
});

test('isDue: missing or invalid last_tick is overdue; today and the future are fresh', () => {
  const model = loadProject(fixture('v2-valid'));
  assert.equal(isDue(model, '2026-12-03'), true);
  assert.equal(isDue(model, '2026-12-02'), false);
  assert.equal(isDue(model, '2026-12-01'), false);
  assert.equal(isDue({ state: null }, '2026-12-02'), true);
});

test('tick on 2026-12-09 archives by closed month, resolves, flags, re-renders and bumps STATE', () => {
  const { dir, cleanup } = project();
  const before = read(dir, 'proma/LOG.md');
  const plan = tick(dir, '2026-12-09');
  assert.equal(plan.due, true);

  const backlog = read(dir, 'proma/BACKLOG.md');
  for (const id of ['TASK-003', 'TASK-007', 'TASK-008']) assert.doesNotMatch(backlog, new RegExp(`### ${id}`));
  assert.match(backlog, /### TASK-004/);

  const nov = read(dir, 'proma/archive/2026-11.md');
  const order = ['TASK-003', 'TASK-008', 'TASK-007'].map((id) => nov.indexOf(`### ${id} —`));
  assert.ok(order.every((n) => n > 0) && order[0] < order[1] && order[1] < order[2], 'ordered by closed then ID, appended');
  assert.match(nov, /^# Archive — 2026-11\n/);
  const dec = read(dir, 'proma/archive/2026-12.md');
  assert.match(dec, /^# Archive — 2026-12\n\n### IN-006 — /);
  assert.doesNotMatch(read(dir, 'proma/INBOX.md'), /### IN-006/);

  assert.equal(field(dir, 'proma/INBOX.md', 'IN-003', 'status'), 'resolved');
  assert.equal(field(dir, 'proma/INBOX.md', 'IN-003', 'closed'), '2026-12-09');
  for (const id of ['IN-004', 'IN-005', 'IN-007']) assert.equal(field(dir, 'proma/INBOX.md', id, 'flag'), 'red');
  assert.equal(field(dir, 'proma/BACKLOG.md', 'TASK-004', 'flag'), 'yellow');

  const state = read(dir, 'proma/STATE.md');
  assert.match(state, /last_tick: 2026-12-09\ntick_count: 15\nlast_agent: test\/agent/);
  assert.match(state, /## Flags\n- red: IN-004 — unanswered 11d\n- red: IN-005 — unanswered 9d\n- red: IN-007 — unanswered 16d\n- yellow: TASK-004 — /);

  const log = read(dir, 'proma/LOG.md');
  assert.ok(log.startsWith(before), 'existing LOG lines untouched');
  const added = log.slice(before.length).trim().split('\n');
  assert.deepEqual(added, [
    '- 2026-12-09 [test/agent] IN-003 resolved — answer applied, item resolved',
    '- 2026-12-09 [test/agent] - tick — archived 4, flagged 4, healed 0',
  ]);

  const views = renderViews(loadProject(dir));
  assert.equal(read(dir, 'proma/TODO.md'), views.todo);
  assert.equal(read(dir, 'proma/PROGRESS.md'), views.progress);
  assert.match(views.todo, /As of 2026-12-09/);
  cleanup();
});

test('ticking twice in one day is a no-op the second time', () => {
  const { dir, cleanup } = project();
  tick(dir, '2026-12-09');
  const snapshot = ['STATE', 'LOG', 'BACKLOG', 'INBOX', 'TODO', 'PROGRESS'].map((n) => read(dir, `proma/${n}.md`));
  const again = tick(dir, '2026-12-09');
  assert.equal(again.due, false);
  assert.deepEqual(again.changes, []);
  assert.deepEqual(['STATE', 'LOG', 'BACKLOG', 'INBOX', 'TODO', 'PROGRESS'].map((n) => read(dir, `proma/${n}.md`)), snapshot);
  cleanup();
});

test('planTick is pure: nothing on disk changes until the plan is written', () => {
  const { dir, cleanup } = project();
  const snap = (d) => readdirSync(d, { recursive: true }).sort().map((f) => f);
  const files = snap(dir);
  const bytes = read(dir, 'proma/STATE.md');
  planTick(loadProject(dir), '2026-12-09', { agent: AGENT });
  assert.deepEqual(snap(dir), files);
  assert.equal(read(dir, 'proma/STATE.md'), bytes);
  cleanup();
});

test('--force on the same day still runs: STATE bumps, archive is a no-op', () => {
  const { dir, cleanup } = project();
  const plan = tick(dir, '2026-12-02', { force: true });
  assert.equal(plan.due, false);
  assert.ok(plan.changes.length > 0);
  assert.equal(field(dir, 'proma/INBOX.md', 'IN-003', 'status'), 'resolved');
  assert.match(read(dir, 'proma/STATE.md'), /tick_count: 15/);
  assert.ok(existsSync(join(dir, 'proma/archive/2026-11.md')));
  assert.doesNotMatch(read(dir, 'proma/BACKLOG.md'), /### TASK-001/);
  cleanup();
});

test('inbox staleness boundaries: 2d none, 3d and 6d yellow, 7d red; only open items; stale flag removed', () => {
  const { dir, cleanup } = project(withInbox(
    inItem('IN-010', { status: 'open', opened: '2026-12-08' }),
    inItem('IN-011', { status: 'open', opened: '2026-12-09', flag: 'red' }),
    inItem('IN-012', { status: 'open', opened: '2026-12-04' }),
    inItem('IN-013', { status: 'open', opened: '2026-12-03' }),
    inItem('IN-014', { status: 'open', opened: '2026-11-01', flag: 'red' }, 'yes'),
  ));
  tick(dir, '2026-12-10');
  const f = (id) => field(dir, 'proma/INBOX.md', id, 'flag');
  assert.equal(f('IN-010'), undefined);
  assert.equal(f('IN-011'), undefined, '1d old: stale flag removed');
  assert.equal(f('IN-012'), 'yellow');
  assert.equal(f('IN-013'), 'red');
  assert.equal(field(dir, 'proma/INBOX.md', 'IN-014', 'status'), 'answered', 'an answer found by the tick');
  assert.equal(f('IN-014'), undefined, 'answered items carry no flag');
  assert.equal(field(dir, 'proma/INBOX.md', 'IN-014', 'answered'), '2026-12-10');
  assert.match(read(dir, 'proma/LOG.md'), /IN-014 answered — /);
  cleanup();
});

test('flags 3d is yellow exactly', () => {
  const { dir, cleanup } = project(withInbox(inItem('IN-010', { status: 'open', opened: '2026-12-07' })));
  tick(dir, '2026-12-10');
  assert.equal(field(dir, 'proma/INBOX.md', 'IN-010', 'flag'), 'yellow');
  cleanup();
});

test('stale in_progress tasks: 7d since the newest LOG mention is yellow, 6d is not; other flags removed', () => {
  const { dir, cleanup } = project(withBacklog(
    task('TASK-020', { status: 'in_progress', opened: '2026-11-01' }),
    task('TASK-021', { status: 'in_progress', opened: '2026-11-01' }),
    task('TASK-022', { status: 'in_progress', opened: '2026-12-02' }),
    task('TASK-023', { status: 'open', flag: 'yellow' }),
  ));
  write(dir, 'proma/LOG.md', `${read(dir, 'proma/LOG.md')}- 2026-12-03 [a/b] TASK-020 note — touched\n- 2026-12-04 [a/b] TASK-021 note — touched\n`);
  tick(dir, '2026-12-10');
  const f = (id) => field(dir, 'proma/BACKLOG.md', id, 'flag');
  assert.equal(f('TASK-020'), 'yellow');
  assert.equal(f('TASK-021'), undefined);
  assert.equal(f('TASK-022'), 'yellow', 'no LOG mention: measured from opened');
  assert.equal(f('TASK-023'), undefined);
  assert.match(read(dir, 'proma/STATE.md'), /- yellow: TASK-020 — /);
  cleanup();
});

test('answers: an open IN with an answer becomes answered and unblocks, but resolves on the next tick', () => {
  const { dir, cleanup } = project((d) => {
    withBacklog(task('TASK-030', { status: 'blocked', blocked_by: 'IN-020, TASK-031' }), task('TASK-031', { status: 'open' }),
      task('TASK-032', { status: 'blocked', blocked_by: 'IN-020' }))(d);
    withInbox(inItem('IN-020', { status: 'open', opened: '2026-12-01' }, 'Go with option A.'))(d);
  });
  tick(dir, '2026-12-03');
  assert.equal(field(dir, 'proma/INBOX.md', 'IN-020', 'status'), 'answered');
  assert.equal(field(dir, 'proma/BACKLOG.md', 'TASK-030', 'blocked_by'), 'TASK-031');
  assert.equal(field(dir, 'proma/BACKLOG.md', 'TASK-030', 'status'), 'blocked');
  assert.equal(field(dir, 'proma/BACKLOG.md', 'TASK-032', 'blocked_by'), 'none');
  assert.equal(field(dir, 'proma/BACKLOG.md', 'TASK-032', 'status'), 'open');
  assert.match(read(dir, 'proma/LOG.md'), /TASK-032 unblocked — /);
  tick(dir, '2026-12-04');
  assert.equal(field(dir, 'proma/INBOX.md', 'IN-020', 'status'), 'resolved');
  assert.equal(field(dir, 'proma/INBOX.md', 'IN-020', 'closed'), '2026-12-04');
  cleanup();
});

test('terminal blockers are removed from blocked_by lists', () => {
  const { dir, cleanup } = project(withBacklog(
    task('TASK-040', { status: 'done', closed: '2026-12-01' }),
    task('TASK-041', { status: 'blocked', blocked_by: 'TASK-040, TASK-004, TASK-999' }),
  ));
  tick(dir, '2026-12-03');
  assert.equal(field(dir, 'proma/BACKLOG.md', 'TASK-041', 'blocked_by'), 'TASK-004, TASK-999', 'unknown IDs are left to check');
  assert.equal(field(dir, 'proma/BACKLOG.md', 'TASK-041', 'status'), 'blocked');
  cleanup();
});

test('self-heal recreates missing files from templates and logs each repair', () => {
  const { dir, cleanup } = project((d) => {
    for (const f of ['LOG', 'EXTENSIONS', 'PROTOCOL', 'BACKLOG']) rmSync(join(d, 'proma', `${f}.md`));
  });
  const plan = tick(dir, '2026-12-09');
  assert.match(read(dir, 'proma/LOG.md'), /^# LOG — Lighthouse\n/);
  assert.doesNotMatch(read(dir, 'proma/LOG.md'), /init — ProMa initialized/);
  assert.match(read(dir, 'proma/LOG.md'), /\n\n- 2026-12-09 \[test\/agent\] - healed/);
  assert.match(read(dir, 'proma/LOG.md'), /\[test\/agent\] - healed — recreated proma\/EXTENSIONS\.md from its template/);
  assert.match(read(dir, 'proma/EXTENSIONS.md'), /^# EXTENSIONS — Lighthouse/);
  assert.match(read(dir, 'proma/PROTOCOL.md'), /^<!-- proma-protocol: 2\.0 -->/);
  assert.doesNotMatch(read(dir, 'proma/BACKLOG.md'), /### TASK/, 'seeded template records are not recreated');
  assert.match(read(dir, 'proma/BACKLOG.md'), /^# BACKLOG — Lighthouse/);
  assert.equal(plan.counts.healed, 5, 'four files plus current_task TASK-004, which vanished with BACKLOG');
  assert.match(read(dir, 'proma/LOG.md'), /tick — archived 1, flagged 3, healed 5/);
  cleanup();
});

test('self-heal STATE: missing keys and bad pointers', () => {
  const { dir, cleanup } = project((d) => {
    const state = read(d, 'proma/STATE.md')
      .replace('tick_count: 14\n', '')
      .replace('current_task: TASK-004', 'current_task: TASK-008')
      .replace('current_epic: EPIC-02', 'current_epic: EPIC-01');
    write(d, 'proma/STATE.md', state);
  });
  tick(dir, '2026-12-09');
  const state = read(dir, 'proma/STATE.md');
  assert.match(state, /current_task: none\n/);
  assert.match(state, /task_started: none\n/);
  assert.match(state, /current_epic: EPIC-02\n/, 'closed (archived) epic: first open epic');
  assert.match(state, /tick_count: 1\n/, 'missing key healed to 0, then bumped');
  const log = read(dir, 'proma/LOG.md');
  assert.match(log, /STATE key tick_count was missing/);
  assert.match(log, /current_task TASK-008 is missing or terminal/);
  assert.match(log, /current_epic EPIC-01 is missing or closed/);
  cleanup();
});

test('self-heal: blocked with blocked_by none becomes open; duplicate IDs are reported, never renumbered', () => {
  const { dir, cleanup } = project(withBacklog(
    task('TASK-050', { status: 'blocked' }),
    task('TASK-051', { status: 'open' }),
    task('TASK-051', { status: 'open' }),
  ));
  const plan = tick(dir, '2026-12-09');
  assert.equal(field(dir, 'proma/BACKLOG.md', 'TASK-050', 'status'), 'open');
  assert.match(read(dir, 'proma/LOG.md'), /TASK-050 healed — /);
  assert.equal((read(dir, 'proma/BACKLOG.md').match(/### TASK-051 —/g) ?? []).length, 2);
  assert.match(plan.summary, /duplicate IDs TASK-051/);
  cleanup();
});

test('a terminal record that is already in the archive stays put and is reported', () => {
  const { dir, cleanup } = project((d) => {
    write(d, 'proma/BACKLOG.md', `# BACKLOG — Lighthouse\n\n${task('TASK-001', { status: 'done', closed: '2026-11-10' })}`);
  });
  const plan = tick(dir, '2026-12-09');
  assert.match(read(dir, 'proma/BACKLOG.md'), /### TASK-001/);
  assert.match(plan.summary, /TASK-001 is terminal but already in archive/);
  cleanup();
});

test('records closed less than 7 days ago stay; closed epics archive too', () => {
  const { dir, cleanup } = project((d) => {
    write(d, 'proma/ROADMAP.md', `${read(d, 'proma/ROADMAP.md')}\n### EPIC-04 — Old epic\n- status: closed\n- opened: 2026-11-01\n- closed: 2026-11-20\n- signoff: IN-002\n\n#### Exit criteria\n- [x] done\n`);
  });
  tick(dir, '2026-12-05');
  assert.doesNotMatch(read(dir, 'proma/ROADMAP.md'), /EPIC-04/);
  assert.match(read(dir, 'proma/archive/2026-11.md'), /### EPIC-04 — Old epic/);
  assert.match(read(dir, 'proma/BACKLOG.md'), /### TASK-007/, 'closed 2026-11-30 is only 5d old on 12-05: stays');
  assert.doesNotMatch(read(dir, 'proma/BACKLOG.md'), /### TASK-008/, 'closed 2026-11-28 is exactly 7d old: moves');
  cleanup();
});

test('line endings and BOM of touched files are preserved (CRLF)', () => {
  const { dir, cleanup } = project((d) => {
    const p = join(d, 'proma', 'BACKLOG.md');
    writeFileSync(p, `﻿${readFileSync(p, 'utf8').replace(/\n/g, '\r\n')}`);
  });
  tick(dir, '2026-12-09');
  const raw = readFileSync(join(dir, 'proma', 'BACKLOG.md'), 'utf8');
  assert.ok(raw.startsWith('﻿'));
  assert.equal(/[^\r]\n/.test(raw), false);
  assert.match(raw, /flag: yellow\r\n/);
  assert.equal(readFileSync(join(dir, 'proma', 'STATE.md'), 'utf8').includes('\r'), false, 'LF files stay LF');
  cleanup();
});

test('a corrupt STATE frontmatter stops the tick with E_STATE and a major skew with E_SKEW', () => {
  const corrupt = project((d) => write(d, 'proma/STATE.md', '# no frontmatter\n'));
  assert.throws(() => planTick(loadProject(corrupt.dir), '2026-12-09', { agent: AGENT }), { code: 'E_STATE' });
  corrupt.cleanup();
  const skew = project((d) => write(d, 'proma/STATE.md', read(d, 'proma/STATE.md').replace('protocol: 2.0', 'protocol: 3.0')));
  assert.throws(() => planTick(loadProject(skew.dir), '2026-12-09', { agent: AGENT }), { code: 'E_SKEW' });
  skew.cleanup();
});

test('a project without STATE.md is recreated from the template', () => {
  const { dir, cleanup } = project((d) => rmSync(join(d, 'proma', 'STATE.md')));
  tick(dir, '2026-12-09');
  const state = read(dir, 'proma/STATE.md');
  assert.match(state, /last_tick: 2026-12-09\ntick_count: 1\n/);
  assert.match(state, /current_epic: EPIC-02/);
  assert.match(state, /next: run proma check/);
  cleanup();
});

test('an unavailable template directory leaves missing files alone', () => {
  const { dir, cleanup } = project((d) => rmSync(join(d, 'proma', 'EXTENSIONS.md')));
  const empty = tempDir();
  const plan = planTick(loadProject(dir), '2026-12-09', { agent: AGENT, specDir: empty.dir });
  assert.equal(plan.changes.some((c) => c.path === 'proma/EXTENSIONS.md'), false);
  empty.cleanup();
  cleanup();
});

test('findRoot walks up to the directory holding proma/', () => {
  const { dir, cleanup } = project();
  assert.equal(findRoot(join(dir, 'proma', 'decisions')), dir);
  assert.equal(findRoot(dir), dir);
  const none = tempDir();
  assert.equal(findRoot(join(none.dir)), findRoot(none.dir));
  none.cleanup();
  cleanup();
});

test('next task in the summary follows boot step 6', () => {
  const { dir, cleanup } = project(withBacklog(
    task('TASK-060', { status: 'open', priority: 'low' }),
    task('TASK-061', { status: 'open', priority: 'critical', epic: 'EPIC-03' }),
    task('TASK-062', { status: 'open', priority: 'critical', epic: 'EPIC-02' }),
  ));
  const plan = tick(dir, '2026-12-09');
  assert.match(plan.summary, /next task: TASK-062 \(critical\)/);
  cleanup();
});
