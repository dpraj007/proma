// Finding 1: commit order of writeAll (STATE last) and idempotent archiving.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import tick from '../../cli/commands/tick.mjs';
import { writeAll } from '../../cli/lib/fsx.mjs';
import { planTick } from '../../cli/lib/tick.mjs';
import { loadProject } from '../../cli/lib/project.mjs';
import { fixture, tempCopy, tempDir } from './_helpers.mjs';

const io = (cwd, env = {}) => {
  const out = [];
  const err = [];
  return { io: { cwd, env: { PROMA_TODAY: '2026-12-09', ...env }, stdout: (s) => out.push(s), stderr: (s) => err.push(s) }, out, err };
};
const read = (dir, rel) => readFileSync(join(dir, ...rel.split('/')), 'utf8');

test('writeAll commits new and archive files first and STATE.md last', () => {
  const t = tempDir();
  try {
    mkdirSync(join(t.dir, 'proma'));
    writeFileSync(join(t.dir, 'proma', 'STATE.md'), 's0');
    writeFileSync(join(t.dir, 'proma', 'BACKLOG.md'), 'b0');
    mkdirSync(join(t.dir, 'proma', 'archive'));
    writeFileSync(join(t.dir, 'proma', 'archive', '2026-10.md'), 'a0');
    const order = [];
    // Observe the commit order through a failing rename (LOG.md is a directory).
    mkdirSync(join(t.dir, 'proma', 'LOG.md'));
    assert.throws(() => writeAll(t.dir, [
      { path: 'proma/STATE.md', content: 's1' },
      { path: 'proma/BACKLOG.md', content: 'b1' },
      { path: 'proma/LOG.md', content: 'l1' },
      { path: 'proma/archive/2026-10.md', content: 'a1' },
      { path: 'proma/archive/2026-11.md', content: 'new' },
    ]), (e) => {
      order.push(...e.details.changed);
      return e.code === 'E_WRITE' && e.details.failed === 'proma/LOG.md';
    });
    assert.equal(read(t.dir, 'proma/STATE.md'), 's0', 'STATE is the commit marker and must not be bumped');
    assert.ok(order.indexOf('proma/archive/2026-11.md') >= 0 && order.indexOf('proma/archive/2026-10.md') >= 0);
    assert.ok(!order.includes('proma/STATE.md'));
  } finally { t.cleanup(); }
});

test('a failing archive rename leaves BACKLOG, LOG and STATE untouched (no record loss)', async () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  try {
    mkdirSync(join(dir, 'proma', 'archive', '2026-12.md'));
    const before = ['proma/BACKLOG.md', 'proma/STATE.md', 'proma/LOG.md', 'proma/INBOX.md'].map((p) => read(dir, p));
    const run = io(dir);
    assert.equal(await tick.run([], run.io), 1);
    assert.deepEqual(['proma/BACKLOG.md', 'proma/STATE.md', 'proma/LOG.md', 'proma/INBOX.md'].map((p) => read(dir, p)), before);
  } finally { cleanup(); }
});

test('archiving is idempotent: a record already archived identically is only dropped from the live file', () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  try {
    const first = planTick(loadProject(dir), '2026-12-09', { agent: 'test/agent' });
    const archived = first.changes.filter((c) => c.path.startsWith('proma/archive/'));
    assert.ok(archived.length > 0);
    // Simulate a crash after the archive files were committed but before BACKLOG/STATE.
    writeAll(dir, archived);
    const second = planTick(loadProject(dir), '2026-12-09', { agent: 'test/agent' });
    assert.doesNotMatch(second.summary, /duplicate ID/);
    writeAll(dir, second.changes);
    const model = loadProject(dir);
    const ids = model.archive.flatMap((a) => a.doc.records.map((r) => r.id));
    assert.equal(new Set(ids).size, ids.length, 'no ID is archived twice');
    const live = [...model.backlog.records, ...model.inbox.records].map((r) => r.id);
    for (const id of ids) assert.ok(!live.includes(id), `${id} left the live file`);
  } finally { cleanup(); }
});

test('a differing archive copy is still a duplicate clash and the live record stays', () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  try {
    const first = planTick(loadProject(dir), '2026-12-09', { agent: 'test/agent' });
    const arch = first.changes.find((c) => c.path.startsWith('proma/archive/') && c.content.includes('### TASK-003 — '));
    writeAll(dir, [{ path: arch.path, content: arch.content.replace(/^(### TASK-003 — .*)$/m, '$1 (edited)') }]);
    const second = planTick(loadProject(dir), '2026-12-09', { agent: 'test/agent' });
    assert.match(second.warnings.join(' | '), /already in archive\//);
  } finally { cleanup(); }
});
