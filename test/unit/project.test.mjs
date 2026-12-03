import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { loadProject, allRecords, idIndex } from '../../cli/lib/project.mjs';
import { fixture, tempDir, tempCopy, writeTree } from './_helpers.mjs';

const valid = () => loadProject(fixture('v2-valid'));

test('loads the v2-valid fixture into a complete model', () => {
  const m = valid();
  assert.deepEqual(m.missing.map((x) => x.path), []);
  assert.deepEqual(m.unreadable, []);
  assert.equal(m.promaDirExists, true);
  assert.equal(m.state.frontmatter.values.project, 'Lighthouse');
  assert.equal(m.state.handoff.values.task, 'TASK-004');
  assert.equal(m.state.flags.entries.length, 2);
  assert.deepEqual(m.roadmap.records.map((r) => r.id), ['EPIC-02', 'EPIC-03']);
  assert.equal(m.backlog.records.length, 6);
  assert.equal(m.inbox.records.length, 5);
  assert.deepEqual(m.adrs.map((a) => a.file), ['proma/decisions/ADR-001-use-stock-map-component.md']);
  assert.equal(m.adrs[0].doc.records[0].id, 'ADR-001');
  assert.deepEqual(m.archive.map((a) => a.file), ['proma/archive/2026-11.md']);
  assert.equal(m.archive[0].doc.records.length, 5);
  assert.equal(m.log.present, true);
  assert.equal(m.log.lines.length, 15);
  assert.equal(m.log.lines[0].line, 3);
  assert.equal(m.log.lines[0].parsed.event, 'init');
  assert.equal(m.protocol.version, '2.0');
  assert.ok(m.views.todo.text.startsWith('<!-- DERIVED VIEW'));
  assert.ok(m.views.progress.text.includes('## Counts'));
  assert.equal(m.claudeMd.text.trim(), '@AGENTS.md');
});

test('files map holds decoded text with eol, bom and byte size', () => {
  const m = valid();
  const state = m.files.get('proma/STATE.md');
  assert.equal(state.eol, '\n');
  assert.equal(state.bom, false);
  assert.equal(state.bytes, Buffer.byteLength(state.text, 'utf8'));
  assert.ok(m.files.has('proma/observations.md'));
});

test('extension registry entries, compiled patterns and registered files', () => {
  const ext = valid().extensions;
  assert.equal(ext.present, true);
  assert.equal(ext.entries.length, 1);
  assert.equal(ext.entries[0].prefix, 'OBS');
  assert.equal(ext.entries[0].file, 'observations.md');
  assert.equal(ext.entries[0].pattern, 'OBS-\\d{3,}');
  assert.ok(ext.entries[0].regex.test('OBS-001'));
  assert.ok(!ext.entries[0].regex.test('OBS-1'));
  assert.deepEqual(ext.files.map((f) => [f.file, f.prefix, f.doc.records.length]), [['proma/observations.md', 'OBS', 2]]);
  assert.deepEqual(ext.skipped, []);
});

test('unregistered files under proma/ are ignored', () => {
  const m = loadProject(fixture('v2-invalid', 'unregistered-prefix'));
  assert.deepEqual(m.extensions.entries, []);
  assert.deepEqual(m.extensions.files, []);
  assert.equal(allRecords(m).some((e) => e.id.startsWith('OBS-')), false);
});

test('missing files are recorded with their role, not thrown', () => {
  const m = loadProject(fixture('v2-invalid', 'missing-file'));
  assert.deepEqual(m.missing, [{ path: 'proma/LOG.md', role: 'core' }]);
  assert.equal(m.log.present, false);
  assert.deepEqual(m.log.lines, []);
});

test('an empty directory loads as a model of nulls', () => {
  const t = tempDir();
  try {
    const m = loadProject(t.dir);
    assert.equal(m.promaDirExists, false);
    assert.equal(m.state, null);
    assert.equal(m.roadmap, null);
    assert.equal(m.backlog, null);
    assert.equal(m.inbox, null);
    assert.deepEqual(m.adrs, []);
    assert.deepEqual(m.archive, []);
    assert.equal(m.agentsMd, null);
    assert.equal(m.views.todo, null);
    assert.deepEqual(m.protocol, { present: false, version: null });
    assert.equal(m.missing.filter((x) => x.role === 'core').length, 8);
    assert.deepEqual(allRecords(m), []);
    assert.equal(idIndex(m).size, 0);
  } finally {
    t.cleanup();
  }
});

test('a non-directory root throws E_ROOT', () => {
  assert.throws(() => loadProject(fixture('v2-valid', 'AGENTS.md')), (e) => e.code === 'E_ROOT');
  assert.throws(() => loadProject(fixture('nope-nope')), (e) => e.code === 'E_ROOT');
});

test('AGENTS.md block position and version', () => {
  const a = valid().agentsMd;
  assert.equal(a.blockLine, 9);
  assert.equal(a.blockEndLine, 22);
  assert.equal(a.blockVersion, '2');
  assert.ok(a.blockStartByte > 100 && a.blockStartByte < 500);
  const none = loadProject(fixture('v2-invalid', 'block-missing')).agentsMd;
  assert.equal(none.blockLine, null);
  assert.equal(none.blockStartByte, null);
  const big = loadProject(fixture('v2-invalid', 'budget-agents-block')).agentsMd;
  assert.ok(big.blockStartByte > 20 * 1024);
});

test('vendored protocol version is read from the marker', () => {
  assert.equal(loadProject(fixture('v2-invalid', 'protocol-skew-minor')).protocol.version, '2.1');
  const t = tempDir();
  try {
    writeTree(t.dir, { 'proma/PROTOCOL.md': '# no marker\n' });
    assert.deepEqual(loadProject(t.dir).protocol, { present: true, version: null });
  } finally {
    t.cleanup();
  }
});

test('allRecords: types by file role, archive by prefix, live flag, order', () => {
  const all = allRecords(valid());
  assert.equal(all.length, 2 + 6 + 5 + 1 + 2 + 5);
  const byId = (id) => all.filter((e) => e.id === id);
  assert.deepEqual(byId('TASK-004')[0], {
    type: 'task', prefix: 'TASK', id: 'TASK-004', record: byId('TASK-004')[0].record, file: 'proma/BACKLOG.md', live: true,
  });
  assert.equal(byId('IN-003')[0].type, 'in');
  assert.equal(byId('EPIC-02')[0].type, 'epic');
  assert.equal(byId('ADR-001')[0].type, 'adr');
  assert.equal(byId('OBS-001')[0].type, 'ext');
  assert.equal(byId('IN-001')[0].type, 'in');
  assert.equal(byId('IN-001')[0].live, false);
  assert.equal(byId('IN-001')[0].file, 'proma/archive/2026-11.md');
  assert.equal(byId('EPIC-01')[0].type, 'epic');
  assert.deepEqual(all.slice(0, 2).map((e) => e.id), ['EPIC-02', 'EPIC-03']);
  assert.equal(all[all.length - 1].live, false);
});

test('a record in the wrong file keeps the file role as type and its own prefix', () => {
  const all = allRecords(loadProject(fixture('v2-invalid', 'record-in-wrong-file')));
  const stray = all.find((e) => e.id === 'IN-008');
  assert.equal(stray.type, 'task');
  assert.equal(stray.prefix, 'IN');
  assert.equal(stray.file, 'proma/BACKLOG.md');
});

test('idIndex maps ids to every occurrence (duplicates visible)', () => {
  const m = loadProject(fixture('v2-invalid', 'duplicate-id-archive'));
  const hits = idIndex(m).get('TASK-001');
  assert.equal(hits.length, 2);
  assert.deepEqual(hits.map((h) => h.live), [true, false]);
  assert.equal(idIndex(valid()).get('TASK-004').length, 1);
  assert.equal(idIndex(valid()).get('TASK-404'), undefined);
});

test('the model is immutable', () => {
  const m = valid();
  assert.throws(() => { m.state = null; }, TypeError);
  assert.throws(() => { m.backlog.records.push({}); }, TypeError);
  assert.throws(() => { m.state.frontmatter.values.project = 'x'; }, TypeError);
  assert.throws(() => { m.missing.push({}); }, TypeError);
});

test('v1 fixtures with CRLF and BOM load without throwing', () => {
  const m = loadProject(fixture('v1-drifty'));
  assert.equal(m.files.get('proma/INBOX.md').bom, true);
  assert.equal(m.files.get('proma/INBOX.md').eol, '\r\n');
  assert.ok(m.inbox.lines.length > 100);
  assert.equal(m.adrs.length, 4); // ADR-001..003 plus INDEX.md (all .md files are listed)
  assert.equal(m.state.frontmatter.present, false);
  assert.equal(m.protocol.present, false);
});

test('registered directory, escaping path and invalid regex', () => {
  const t = tempCopy(fixture('v2-valid'));
  try {
    mkdirSync(join(t.dir, 'proma', 'obs'));
    writeFileSync(join(t.dir, 'proma', 'obs', 'one.md'), '### OBS-010 — a\n- logged: 2026-12-01\n');
    writeFileSync(join(t.dir, 'proma', 'obs', 'skip.txt'), 'x');
    writeFileSync(join(t.dir, 'proma', 'EXTENSIONS.md'), [
      '# EXT', '', '### OBS — Observations', '- file: obs/', '- pattern: OBS-(',
      '', '### SEC — Escapes', '- file: ../AGENTS.md',
      '', '### NOF — No file', '- note: nothing', '',
    ].join('\n'));
    const ext = loadProject(t.dir).extensions;
    assert.deepEqual(ext.files.map((f) => f.file), ['proma/obs/one.md']);
    assert.equal(ext.entries[0].regex, null);
    assert.match(ext.entries[0].patternError, /^OBS:/);
    assert.deepEqual(ext.skipped.map((s) => s.prefix), ['SEC', 'NOF']);
    assert.equal(ext.entries[1].regex.test('SEC-001'), true);
  } finally {
    t.cleanup();
  }
});

test('an unreadable path (a directory where a file belongs) is recorded', () => {
  const t = tempCopy(fixture('v2-valid'));
  try {
    rmSync(join(t.dir, 'proma', 'LOG.md'));
    mkdirSync(join(t.dir, 'proma', 'LOG.md'));
    const m = loadProject(t.dir);
    assert.equal(m.unreadable.length, 1);
    assert.equal(m.unreadable[0].path, 'proma/LOG.md');
    assert.ok(m.missing.some((x) => x.path === 'proma/LOG.md'));
  } finally {
    t.cleanup();
  }
});
