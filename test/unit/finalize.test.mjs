// proma finalize-ids: planner (cli/lib/finalize.mjs) and command (cli/commands/finalize-ids.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import finalizeCmd from '../../cli/commands/finalize-ids.mjs';
import { fencedMask, planFinalize, rewriteIds } from '../../cli/lib/finalize.mjs';
import { checkProject } from '../../cli/lib/check/index.mjs';
import { writeAll } from '../../cli/lib/fsx.mjs';
import { loadProject } from '../../cli/lib/project.mjs';
import { renderViews } from '../../cli/lib/render.mjs';
import { fixture, tempCopy } from './_helpers.mjs';

const AGENT = 'jules/gemini-3';
const DATE = '2026-12-02';
const PROV = /\b(?:TASK|IN|ADR)-[a-z][a-z0-9]{0,11}-[1-9]\d*/g;

const BACKLOG_ADD = `
### TASK-042 — Main branch task
- status: done
- epic: EPIC-02
- priority: normal
- blocked_by: none
- opened: 2026-11-30
- closed: 2026-12-01

### TASK-feat-1 — Add queue
- status: open
- epic: EPIC-02
- priority: high
- blocked_by: none
- opened: 2026-12-01
- summary: Needs ADR-feat-1.

### TASK-feat-2 — Drain queue
- status: blocked
- epic: EPIC-02
- priority: normal
- blocked_by: IN-feat-1
- opened: 2026-12-01
- note: after TASK-feat-1, not TASK-feat-10

#### Notes
Depends on TASK-feat-1 (see \`TASK-feat-1\`).

\`\`\`
TASK-feat-1 must stay verbatim in this fence
\`\`\`

### TASK-feat-10 — Tenth task
- status: open
- epic: EPIC-02
- priority: low
- blocked_by: none
- opened: 2026-12-01
`;

const INBOX_ADD = `
### IN-feat-1 — Queue size?
- status: open
- gate: decision
- opened: 2026-12-01
- affects: TASK-feat-2, ADR-feat-1

#### Context
Raised while working on TASK-feat-2.

#### Question
How big is the queue?

#### Answer
<!-- answer below this line -->
`;

const ADR_FILE = `### ADR-feat-1 — Pick queue
- status: proposed
- opened: 2026-12-01
- affects: TASK-feat-1, IN-feat-1

#### Context
Needed by TASK-feat-1.

#### Options
- Option A — fifo: simple.
- Option B — priority: complex.

#### Decision
Use option A.

#### Consequences
IN-feat-1 stays open.
`;

const LOG_ADD = `- 2026-12-01 [${AGENT}] TASK-feat-1 opened — queue task
- 2026-12-01 [${AGENT}] TASK-feat-2 opened — drain task, blocked on IN-feat-1
- 2026-12-01 [${AGENT}] IN-feat-1 opened — queue size question
- 2026-12-01 [${AGENT}] ADR-feat-1 opened — queue discipline
- 2026-12-01 [${AGENT}] TASK-feat-10 opened — tenth task
`;

const ADR_PATH = 'proma/decisions/ADR-feat-1-pick-queue.md';
const NEW_ADR_PATH = 'proma/decisions/ADR-002-pick-queue.md';

const read = (dir, rel) => readFileSync(join(dir, ...rel.split('/')), 'utf8');
const put = (dir, rel, text) => writeFileSync(join(dir, ...rel.split('/')), text);
const append = (dir, rel, text) => put(dir, rel, read(dir, rel) + text);
const edit = (dir, rel, from, to) => put(dir, rel, read(dir, rel).replace(from, to));

/** A copy of v2-valid with the async scenario: TASK-042 on main, provisional records from branch `feat`. */
function scenario() {
  const tmp = tempCopy(fixture('v2-valid'));
  const { dir } = tmp;
  append(dir, 'proma/BACKLOG.md', BACKLOG_ADD);
  append(dir, 'proma/INBOX.md', INBOX_ADD);
  put(dir, ADR_PATH, ADR_FILE);
  append(dir, 'proma/LOG.md', LOG_ADD);
  edit(dir, 'proma/STATE.md', 'current_task: TASK-004', 'current_task: TASK-feat-1');
  edit(dir, 'proma/STATE.md', '- task: TASK-004', '- task: TASK-feat-1');
  return tmp;
}

/** All files under dir as { relPath: bytes }. */
function snapshot(dir, rel = '') {
  return Object.fromEntries(readdirSync(join(dir, rel)).flatMap((name) => {
    const sub = rel ? `${rel}/${name}` : name;
    return statSync(join(dir, sub)).isDirectory()
      ? Object.entries(snapshot(dir, sub))
      : [[sub, readFileSync(join(dir, sub)).toString('latin1')]];
  }));
}

const capture = (cwd, env = {}) => {
  const buf = { out: '', err: '' };
  const io = { cwd, env, stdout: (s) => { buf.out += s; }, stderr: (s) => { buf.err += s; } };
  return { buf, io };
};

const planOf = (dir, opts) => planFinalize(loadProject(dir), opts);

test('v2-valid has nothing to finalize', () => {
  const plan = planOf(fixture('v2-valid'), { date: DATE, agent: AGENT });
  assert.deepEqual(plan, { mapping: [], changes: [], warnings: [] });
});

test('mapping: collision with main holding TASK-042 gives TASK-043; opened/n order; IN and ADR counters', () => {
  const { dir, cleanup } = scenario();
  try {
    const { mapping, warnings } = planOf(dir);
    assert.deepEqual(mapping, [
      { from: 'TASK-feat-1', to: 'TASK-043', file: 'proma/BACKLOG.md' },
      { from: 'TASK-feat-2', to: 'TASK-044', file: 'proma/BACKLOG.md' },
      { from: 'TASK-feat-10', to: 'TASK-045', file: 'proma/BACKLOG.md' },
      { from: 'IN-feat-1', to: 'IN-008', file: 'proma/INBOX.md' },
      { from: 'ADR-feat-1', to: 'ADR-002', file: ADR_PATH },
    ]);
    assert.deepEqual(warnings, []);
  } finally {
    cleanup();
  }
});

test('assignment order: opened date first, then file order, then n', () => {
  const { dir, cleanup } = scenario();
  try {
    edit(dir, 'proma/BACKLOG.md', '### TASK-feat-10 — Tenth task\n- status: open\n- epic: EPIC-02\n- priority: low\n- blocked_by: none\n- opened: 2026-12-01',
      '### TASK-feat-10 — Tenth task\n- status: open\n- epic: EPIC-02\n- priority: low\n- blocked_by: none\n- opened: 2026-11-29');
    append(dir, 'proma/INBOX.md', INBOX_ADD.replace(/IN-feat-1/g, 'IN-aaa-3').replace('2026-12-01', '2026-11-20'));
    const to = Object.fromEntries(planOf(dir).mapping.map((m) => [m.from, m.to]));
    assert.equal(to['TASK-feat-10'], 'TASK-043');
    assert.equal(to['TASK-feat-1'], 'TASK-044');
    assert.equal(to['TASK-feat-2'], 'TASK-045');
    assert.equal(to['IN-aaa-3'], 'IN-008');
    assert.equal(to['IN-feat-1'], 'IN-009');
  } finally {
    cleanup();
  }
});

test('same opened date: lower file rank, then lower n, wins', () => {
  const { dir, cleanup } = scenario();
  try {
    // Reverse the two records in BACKLOG order: n still decides within one file.
    const text = read(dir, 'proma/BACKLOG.md');
    const [head, rest] = text.split('### TASK-feat-1 — Add queue');
    const [one, tail] = rest.split('### TASK-feat-2 — Drain queue');
    put(dir, 'proma/BACKLOG.md', `${head}### TASK-feat-2 — Drain queue${tail}### TASK-feat-1 — Add queue${one}`);
    const to = Object.fromEntries(planOf(dir).mapping.map((m) => [m.from, m.to]));
    assert.equal(to['TASK-feat-1'], 'TASK-043');
    assert.equal(to['TASK-feat-2'], 'TASK-044');
  } finally {
    cleanup();
  }
});

test('after finalize the project passes check --strict with zero findings', () => {
  const { dir, cleanup } = scenario();
  try {
    const before = checkProject(loadProject(dir), { strict: true });
    assert.ok(before.errors > 0, 'provisional IDs are strict errors before finalizing');
    const plan = planOf(dir, { date: DATE, agent: AGENT });
    writeAll(dir, plan.changes);
    const after = checkProject(loadProject(dir), { strict: true });
    assert.deepEqual(after.findings, []);
  } finally {
    cleanup();
  }
});

test('every reference is rewritten, token boundaries hold, fences stay verbatim', () => {
  const { dir, cleanup } = scenario();
  try {
    writeAll(dir, planOf(dir, { date: DATE, agent: AGENT }).changes);
    const backlog = read(dir, 'proma/BACKLOG.md');
    assert.match(backlog, /### TASK-043 — Add queue/);
    assert.match(backlog, /### TASK-044 — Drain queue/);
    assert.match(backlog, /### TASK-045 — Tenth task/);
    assert.match(backlog, /- blocked_by: IN-008\n/);
    assert.match(backlog, /- note: after TASK-043, not TASK-045\n/);
    assert.match(backlog, /- summary: Needs ADR-002\.\n/);
    assert.match(backlog, /Depends on TASK-043 \(see `TASK-043`\)/);
    assert.match(backlog, /```\nTASK-feat-1 must stay verbatim in this fence\n```/);
    assert.doesNotMatch(backlog, /TASK-0430|TASK-04[0-9]{2,}0\b/);
    const inbox = read(dir, 'proma/INBOX.md');
    assert.match(inbox, /### IN-008 — Queue size\?/);
    assert.match(inbox, /- affects: TASK-044, ADR-002\n/);
    assert.match(inbox, /Raised while working on TASK-044\./);
    const adr = read(dir, NEW_ADR_PATH);
    assert.match(adr, /^### ADR-002 — Pick queue\n/);
    assert.match(adr, /- affects: TASK-043, IN-008\n/);
    assert.match(adr, /Needed by TASK-043\./);
    const state = read(dir, 'proma/STATE.md');
    assert.match(state, /^current_task: TASK-043$/m);
    assert.match(state, /^- task: TASK-043$/m);
    const log = read(dir, 'proma/LOG.md');
    assert.match(log, /\] TASK-043 opened — queue task/);
    assert.match(log, /\] TASK-044 opened — drain task, blocked on IN-008/);
    assert.match(log, /\] TASK-045 opened/);
    assert.match(log, /\] ADR-002 opened/);
  } finally {
    cleanup();
  }
});

test('LOG: one finalized line per mapping, and finalized lines are never rewritten', () => {
  const { dir, cleanup } = scenario();
  try {
    writeAll(dir, planOf(dir, { date: DATE, agent: AGENT }).changes);
    const lines = read(dir, 'proma/LOG.md').split('\n');
    const fin = lines.filter((l) => / finalized — /.test(l));
    assert.deepEqual(fin, [
      `- ${DATE} [${AGENT}] TASK-043 finalized — was TASK-feat-1`,
      `- ${DATE} [${AGENT}] TASK-044 finalized — was TASK-feat-2`,
      `- ${DATE} [${AGENT}] TASK-045 finalized — was TASK-feat-10`,
      `- ${DATE} [${AGENT}] IN-008 finalized — was IN-feat-1`,
      `- ${DATE} [${AGENT}] ADR-002 finalized — was ADR-feat-1`,
    ]);
    const leftovers = lines.filter((l) => !/ finalized — /.test(l) && PROV.test(l));
    assert.deepEqual(leftovers, []);
    // A later provisional TASK-feat-1 must not corrupt the history line.
    const again = rewriteIds(read(dir, 'proma/LOG.md'), new Map([['TASK-feat-1', 'TASK-099']]), (l) => / finalized — /.test(l));
    assert.match(again.text, /was TASK-feat-1/);
  } finally {
    cleanup();
  }
});

test('without date and agent the planner adds no LOG lines', () => {
  const { dir, cleanup } = scenario();
  try {
    const paths = planOf(dir).changes.map((c) => c.path);
    const log = planOf(dir).changes.find((c) => c.path === 'proma/LOG.md');
    assert.ok(paths.includes('proma/LOG.md'), 'old lines are still rewritten');
    assert.doesNotMatch(log.content, /finalized/);
  } finally {
    cleanup();
  }
});

test('the ADR file is renamed: delete plus create', () => {
  const { dir, cleanup } = scenario();
  try {
    const { changes } = planOf(dir, { date: DATE, agent: AGENT });
    assert.deepEqual(changes.filter((c) => c.path === ADR_PATH), [{ path: ADR_PATH, content: null }]);
    assert.equal(changes.filter((c) => c.path === NEW_ADR_PATH).length, 1);
    writeAll(dir, changes);
    assert.equal(existsSync(join(dir, ...ADR_PATH.split('/'))), false);
    assert.equal(existsSync(join(dir, ...NEW_ADR_PATH.split('/'))), true);
  } finally {
    cleanup();
  }
});

test('running again is a no-op', async () => {
  const { dir, cleanup } = scenario();
  try {
    const first = capture(dir, { PROMA_TODAY: DATE });
    assert.equal(await finalizeCmd.run(['--agent', AGENT], first.io), 0);
    const snap = snapshot(dir);
    const second = capture(dir, { PROMA_TODAY: DATE });
    assert.equal(await finalizeCmd.run(['--agent', AGENT], second.io), 0);
    assert.match(second.buf.out, /nothing to finalize/);
    assert.deepEqual(snapshot(dir), snap);
    assert.deepEqual(planOf(dir, { date: DATE, agent: AGENT }), { mapping: [], changes: [], warnings: [] });
  } finally {
    cleanup();
  }
});

test('--dry-run prints the mapping and writes nothing', async () => {
  const { dir, cleanup } = scenario();
  try {
    const snap = snapshot(dir);
    const { buf, io } = capture(dir, { PROMA_TODAY: DATE });
    assert.equal(await finalizeCmd.run(['--dry-run'], io), 0);
    assert.match(buf.out, /TASK-feat-1 -> TASK-043/);
    assert.match(buf.out, /ADR-feat-1 -> ADR-002/);
    assert.match(buf.out, /dry run/);
    assert.deepEqual(snapshot(dir), snap);
  } finally {
    cleanup();
  }
});

test('a real run writes the files, re-renders the views and logs; views match renderViews', async () => {
  const { dir, cleanup } = scenario();
  try {
    const { buf, io } = capture(dir, { PROMA_TODAY: DATE });
    assert.equal(await finalizeCmd.run(['--agent', AGENT], io), 0);
    assert.match(buf.out, /TASK-feat-10 -> TASK-045/);
    const model = loadProject(dir);
    assert.equal(model.views.todo.text, renderViews(model).todo);
    assert.equal(model.views.progress.text, renderViews(model).progress);
    assert.match(model.views.todo.text, /TASK-043/);
    assert.match(model.views.progress.text, /finalized — was /);
    assert.deepEqual(checkProject(model, { strict: true }).findings, []);
  } finally {
    cleanup();
  }
});

test('--root is honoured and an unknown option exits 2', async () => {
  const { dir, cleanup } = scenario();
  try {
    const rooted = capture(join(dir, 'proma'), { PROMA_TODAY: DATE });
    assert.equal(await finalizeCmd.run(['--root', dir, '--dry-run'], rooted.io), 0);
    assert.match(rooted.buf.out, /TASK-043/);
    const bad = capture(dir);
    assert.equal(await finalizeCmd.run(['--nope'], bad.io), 2);
    assert.match(bad.buf.err, /unknown option --nope/);
    const noAgent = capture(dir);
    assert.equal(await finalizeCmd.run(['--agent', 'not an id'], noAgent.io), 2);
  } finally {
    cleanup();
  }
});

test('no proma/ directory: exit 2', async () => {
  const { dir, cleanup } = tempCopy(join(fixture('v2-valid'), 'proma', 'archive'));
  try {
    const { buf, io } = capture(dir);
    assert.equal(await finalizeCmd.run([], io), 2);
    assert.match(buf.err, /no proma\//);
  } finally {
    cleanup();
  }
});

test('a project with an unrelated check error is refused and left untouched', async () => {
  const { dir, cleanup } = scenario();
  try {
    edit(dir, 'proma/BACKLOG.md', '### TASK-006 — Document uplink failure modes\n- status: open', '### TASK-006 — Document uplink failure modes\n- status: bogus');
    const snap = snapshot(dir);
    for (const args of [[], ['--dry-run']]) {
      const { buf, io } = capture(dir, { PROMA_TODAY: DATE });
      assert.equal(await finalizeCmd.run(args, io), 1);
      assert.match(buf.err, /refusing to finalize/);
      assert.match(buf.err, /proma\/BACKLOG\.md:\d+: error [a-z-]+:/);
      assert.doesNotMatch(buf.err, /provisional-id/);
    }
    assert.deepEqual(snapshot(dir), snap);
  } finally {
    cleanup();
  }
});

test('CRLF and BOM are preserved, including the renamed ADR file and new LOG lines', async () => {
  const { dir, cleanup } = scenario();
  try {
    const crlf = ['proma/BACKLOG.md', 'proma/LOG.md', 'proma/STATE.md', ADR_PATH, 'proma/TODO.md'];
    crlf.forEach((rel) => put(dir, rel, `﻿${read(dir, rel).replace(/\n/g, '\r\n')}`));
    const { io } = capture(dir, { PROMA_TODAY: DATE });
    assert.equal(await finalizeCmd.run(['--agent', AGENT], io), 0);
    const files = ['proma/BACKLOG.md', 'proma/LOG.md', 'proma/STATE.md', NEW_ADR_PATH, 'proma/TODO.md'];
    for (const rel of files) {
      const raw = read(dir, rel);
      assert.equal(raw.startsWith('﻿'), true, `${rel} keeps its BOM`);
      assert.equal(/(?<!\r)\n/.test(raw), false, `${rel} has only CRLF`);
      assert.equal(raw.includes('﻿', 1), false);
    }
    assert.match(read(dir, 'proma/LOG.md'), /TASK-043 finalized — was TASK-feat-1\r\n/);
    assert.equal(read(dir, 'proma/INBOX.md').includes('\r'), false, 'LF files stay LF');
    assert.deepEqual(checkProject(loadProject(dir), { strict: true }).findings, []);
  } finally {
    cleanup();
  }
});

test('PROTOCOL.md and files outside proma/ are never touched', () => {
  const { dir, cleanup } = scenario();
  try {
    append(dir, 'proma/PROTOCOL.md', '\nSee TASK-feat-1.\n');
    append(dir, 'AGENTS.md', '\nSee TASK-feat-1.\n');
    const paths = planOf(dir, { date: DATE, agent: AGENT }).changes.map((c) => c.path);
    assert.equal(paths.includes('proma/PROTOCOL.md'), false);
    assert.equal(paths.includes('AGENTS.md'), false);
    assert.ok(paths.every((p) => p.startsWith('proma/')));
  } finally {
    cleanup();
  }
});

test('flags are re-sorted when finalization changes the ID order', () => {
  const { dir, cleanup } = scenario();
  try {
    append(dir, 'proma/INBOX.md', INBOX_ADD.replace(/IN-feat-1/g, 'IN-aaa-1').replace('2026-12-01', '2026-12-02'));
    edit(dir, 'proma/STATE.md', '- yellow: IN-004 — unanswered 4d\n', '- yellow: IN-004 — unanswered 4d\n- yellow: IN-aaa-1 — unanswered 0d\n- yellow: IN-feat-1 — unanswered 1d\n');
    const state = planOf(dir).changes.find((c) => c.path === 'proma/STATE.md').content;
    const flags = state.split('\n').filter((l) => l.startsWith('- yellow: '));
    assert.deepEqual(flags.map((l) => l.split(' ')[2]), ['IN-004', 'IN-008', 'IN-009']);
    assert.match(state, /- yellow: IN-008 — unanswered 1d/);
  } finally {
    cleanup();
  }
});

test('warnings: a duplicate provisional ID, an unknown reference and an unrenamable ADR file', () => {
  const { dir, cleanup } = scenario();
  try {
    append(dir, 'proma/BACKLOG.md', '\n### TASK-feat-1 — Duplicate\n- status: open\n- epic: EPIC-02\n- priority: low\n- blocked_by: none\n- opened: 2026-12-02\n');
    edit(dir, 'proma/BACKLOG.md', '- summary: Needs ADR-feat-1.', '- summary: Needs ADR-feat-1 and TASK-zzz-9.');
    const { mapping, warnings } = planOf(dir);
    assert.equal(mapping.filter((m) => m.from === 'TASK-feat-1').length, 1);
    assert.ok(warnings.some((w) => /TASK-feat-1.*more than one record/.test(w)), warnings.join('|'));
    assert.ok(warnings.some((w) => /TASK-zzz-9.*no record/.test(w)), warnings.join('|'));
  } finally {
    cleanup();
  }
});

test('an ADR whose file name does not carry its ID is not renamed, with a warning', () => {
  const { dir, cleanup } = scenario();
  try {
    writeAll(dir, [{ path: ADR_PATH, content: null }, { path: 'proma/decisions/notes.md', content: ADR_FILE }]);
    const { changes, warnings } = planOf(dir);
    assert.ok(warnings.some((w) => /notes\.md.*not renamed/.test(w)), warnings.join('|'));
    assert.ok(changes.some((c) => c.path === 'proma/decisions/notes.md' && /ADR-002/.test(c.content)));
  } finally {
    cleanup();
  }
});

test('rewriteIds: token boundaries', () => {
  const map = new Map([['TASK-feat-1', 'TASK-043']]);
  const r = rewriteIds('TASK-feat-1, TASK-feat-10, xTASK-feat-1, TASK-feat-1-b, (TASK-feat-1). TASK-feat-1\n', map);
  assert.equal(r.text, 'TASK-043, TASK-feat-10, xTASK-feat-1, TASK-feat-1-b, (TASK-043). TASK-043\n');
  assert.deepEqual(r.unmapped, ['TASK-feat-10']);
});

test('rewriteIds: fenced code is skipped (backtick and tilde, unclosed to EOF); inline code and comments are rewritten', () => {
  const map = new Map([['IN-a-1', 'IN-009']]);
  const text = ['IN-a-1', '```md', 'IN-a-1', '```', '`IN-a-1`', '<!-- IN-a-1 -->', '~~~~', 'IN-a-1', '~~~', 'IN-a-1', '~~~~', 'IN-a-1', '```', 'IN-a-1'].join('\n');
  assert.equal(rewriteIds(text, map).text, ['IN-009', '```md', 'IN-a-1', '```', '`IN-009`', '<!-- IN-009 -->', '~~~~', 'IN-a-1', '~~~', 'IN-a-1', '~~~~', 'IN-009', '```', 'IN-a-1'].join('\n'));
  assert.deepEqual(fencedMask(['a', '```', 'b', '```', 'c']), [false, true, true, true, false]);
});

test('rewriteIds never mutates its input map and returns fresh data', () => {
  const map = Object.freeze(new Map([['IN-a-1', 'IN-009']]));
  assert.equal(rewriteIds('IN-a-1', map).text, 'IN-009');
  assert.equal(map.size, 1);
});

test('the LOG agent comes from PROMA_AGENT, else proma-cli/<version>; works through the proma entry point', async () => {
  const { main } = await import('../../cli/proma.mjs');
  const first = scenario();
  const second = scenario();
  try {
    const a = capture(first.dir, { PROMA_TODAY: DATE, PROMA_AGENT: 'codex/gpt-5.5' });
    assert.equal(await main(['finalize-ids'], a.io), 0);
    assert.match(read(first.dir, 'proma/LOG.md'), /\[codex\/gpt-5\.5\] TASK-043 finalized/);
    const b = capture(second.dir, { PROMA_TODAY: DATE, PROMA_AGENT: 'bad agent' });
    assert.equal(await main(['finalize-ids'], b.io), 0);
    assert.match(read(second.dir, 'proma/LOG.md'), /\[proma-cli\/\S+\] TASK-043 finalized/);
  } finally {
    first.cleanup();
    second.cleanup();
  }
});
