// Size caps: project files over 2 MB are skipped and reported, directory scans stop at 500 files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { loadProject, MAX_DIR_FILES, MAX_FILE_BYTES } from '../../cli/lib/project.mjs';
import { checkProject } from '../../cli/lib/check/index.mjs';
import { fixture, tempCopy } from './_helpers.mjs';

const BIG = 'x'.repeat(99).concat('\n').repeat(Math.ceil((MAX_FILE_BYTES + 1) / 100));

test('limits are 2 MB per file and 500 files per directory', () => {
  assert.equal(MAX_FILE_BYTES, 2 * 1024 * 1024);
  assert.equal(MAX_DIR_FILES, 500);
});

test('a core file over 2 MB is skipped, recorded in unreadable and reported by check', () => {
  const t = tempCopy(fixture('v2-valid'));
  try {
    writeFileSync(join(t.dir, 'proma', 'BACKLOG.md'), BIG);
    const model = loadProject(t.dir);
    assert.equal(model.backlog, null);
    assert.equal(model.files.has('proma/BACKLOG.md'), false);
    assert.deepEqual(model.unreadable, [{ path: 'proma/BACKLOG.md', message: 'file too large (>2 MB)' }]);
    const hit = checkProject(model).findings.find((f) => f.file === 'proma/BACKLOG.md' && f.rule === 'missing-file');
    assert.match(hit.message, /file too large \(>2 MB\)/);
  } finally {
    t.cleanup();
  }
});

test('a file of exactly 2 MB is still read', () => {
  const t = tempCopy(fixture('v2-valid'));
  try {
    writeFileSync(join(t.dir, 'proma', 'observations.md'), 'x'.repeat(MAX_FILE_BYTES));
    const model = loadProject(t.dir);
    assert.ok(model.files.has('proma/observations.md'));
    assert.deepEqual(model.unreadable, []);
  } finally {
    t.cleanup();
  }
});

test('oversized ADR, archive and extension files are skipped and reported', () => {
  const t = tempCopy(fixture('v2-valid'));
  try {
    writeFileSync(join(t.dir, 'proma', 'decisions', 'ADR-009-big.md'), BIG);
    writeFileSync(join(t.dir, 'proma', 'archive', '2026-01.md'), BIG);
    writeFileSync(join(t.dir, 'proma', 'observations.md'), BIG);
    const model = loadProject(t.dir);
    assert.deepEqual(model.unreadable.map((u) => u.path).sort(),
      ['proma/archive/2026-01.md', 'proma/decisions/ADR-009-big.md', 'proma/observations.md']);
    const msgs = checkProject(model).findings.filter((f) => f.message.includes('file too large'));
    assert.equal(msgs.length, 3);
    assert.ok(msgs.every((f) => f.rule === 'missing-file' && f.severity === 'error'));
  } finally {
    t.cleanup();
  }
});

test('a directory of extension files is capped at 500 files and the overflow is reported', () => {
  const t = tempCopy(fixture('v2-valid'));
  try {
    mkdirSync(join(t.dir, 'proma', 'obs'));
    for (let i = 0; i < MAX_DIR_FILES + 20; i += 1) {
      writeFileSync(join(t.dir, 'proma', 'obs', `f${String(i).padStart(4, '0')}.md`), `### OBS-${String(i + 1).padStart(3, '0')} — n\n- logged: 2026-12-01\n`);
    }
    writeFileSync(join(t.dir, 'proma', 'EXTENSIONS.md'), '# E\n\n### OBS — o\n- file: obs/\n- pattern: OBS-\\d{3,}\n');
    const model = loadProject(t.dir);
    assert.equal(model.extensions.files.length, MAX_DIR_FILES);
    assert.equal(model.unreadable.length, 1);
    assert.equal(model.unreadable[0].path, 'proma/obs');
    assert.match(model.unreadable[0].message, /more than 500 files/);
    assert.ok(checkProject(model).findings.some((f) => f.file === 'proma/obs' && f.rule === 'missing-file'));
  } finally {
    t.cleanup();
  }
});

test('decisions/ and archive/ listings are capped at 500 files', () => {
  const t = tempCopy(fixture('v2-valid'));
  try {
    for (let i = 0; i < MAX_DIR_FILES + 5; i += 1) {
      writeFileSync(join(t.dir, 'proma', 'decisions', `n${String(i).padStart(4, '0')}.md`), '# x\n');
      writeFileSync(join(t.dir, 'proma', 'archive', `m${String(i).padStart(4, '0')}.md`), '# x\n');
    }
    const model = loadProject(t.dir);
    assert.ok(model.adrs.length <= MAX_DIR_FILES);
    assert.ok(model.archive.length <= MAX_DIR_FILES);
    assert.deepEqual(model.unreadable.map((u) => u.path).sort(), ['proma/archive', 'proma/decisions']);
  } finally {
    t.cleanup();
  }
});

test('the unregistered-prefix scan ignores oversized stray files and stops at 500 files', () => {
  const t = tempCopy(fixture('v2-valid'));
  try {
    mkdirSync(join(t.dir, 'proma', 'stray'));
    writeFileSync(join(t.dir, 'proma', 'stray', 'big.md'), `### ZZ-001 — x\n${BIG}`);
    for (let i = 0; i < MAX_DIR_FILES + 5; i += 1) writeFileSync(join(t.dir, 'proma', 'stray', `s${String(i).padStart(4, '0')}.md`), `### QQ-${i + 1} — x\n`);
    const unreg = checkProject(loadProject(t.dir)).findings.filter((f) => f.rule === 'unregistered-prefix');
    assert.ok(unreg.length <= MAX_DIR_FILES, `${unreg.length} findings`);
    assert.ok(!unreg.some((f) => f.file.endsWith('big.md')), 'the oversized file was not read');
  } finally {
    t.cleanup();
  }
});
