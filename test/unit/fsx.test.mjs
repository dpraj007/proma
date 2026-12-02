import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeAll, resolveInside } from '../../cli/lib/fsx.mjs';
import { tempDir } from './_helpers.mjs';

const all = (dir) => readdirSync(dir, { recursive: true }).map((p) => String(p).replaceAll('\\', '/')).sort();

test('writes new files, creating parent directories', () => {
  const t = tempDir();
  try {
    const res = writeAll(t.dir, [{ path: 'proma/a.md', content: 'A\n' }, { path: 'b.md', content: 'B\n' }]);
    assert.equal(readFileSync(join(t.dir, 'proma', 'a.md'), 'utf8'), 'A\n');
    assert.deepEqual(res, { written: ['b.md', 'proma/a.md'], created: ['b.md', 'proma/a.md'], backedUp: [], removed: [] });
    assert.deepEqual(all(t.dir), ['b.md', 'proma', 'proma/a.md']);
  } finally {
    t.cleanup();
  }
});

test('overwrites existing files and leaves no temp files behind', () => {
  const t = tempDir();
  try {
    writeFileSync(join(t.dir, 'a.md'), 'old');
    const res = writeAll(t.dir, [{ path: 'a.md', content: 'new' }]);
    assert.equal(readFileSync(join(t.dir, 'a.md'), 'utf8'), 'new');
    assert.deepEqual(res.created, []);
    assert.deepEqual(all(t.dir), ['a.md']);
  } finally {
    t.cleanup();
  }
});

test('backup copies each original to <file>.bak first', () => {
  const t = tempDir();
  try {
    writeFileSync(join(t.dir, 'a.md'), 'original');
    const res = writeAll(t.dir, [{ path: 'a.md', content: 'new' }, { path: 'fresh.md', content: 'x' }], { backup: true });
    assert.equal(readFileSync(join(t.dir, 'a.md.bak'), 'utf8'), 'original');
    assert.equal(existsSync(join(t.dir, 'fresh.md.bak')), false);
    assert.deepEqual(res.backedUp, ['a.md.bak']);
  } finally {
    t.cleanup();
  }
});

test('null content deletes the file (with optional backup)', () => {
  const t = tempDir();
  try {
    writeFileSync(join(t.dir, 'gone.md'), 'bye');
    const res = writeAll(t.dir, [{ path: 'gone.md', content: null }, { path: 'never-existed.md', content: null }], { backup: true });
    assert.equal(existsSync(join(t.dir, 'gone.md')), false);
    assert.equal(readFileSync(join(t.dir, 'gone.md.bak'), 'utf8'), 'bye');
    assert.deepEqual(res.removed, ['gone.md']);
  } finally {
    t.cleanup();
  }
});

test('rejects path traversal and absolute paths before writing anything', () => {
  const t = tempDir();
  try {
    for (const bad of ['../evil.md', 'a/../../evil.md', 'a/..\\..\\evil.md', 'bad\0name', '', '.']) {
      assert.throws(
        () => writeAll(t.dir, [{ path: 'ok.md', content: 'x' }, { path: bad, content: 'y' }]),
        (e) => e.code === 'E_PATH',
        JSON.stringify(bad),
      );
    }
    const abs = join(t.dir, '..', 'outside.md');
    assert.throws(() => writeAll(t.dir, [{ path: abs, content: 'x' }]), (e) => e.code === 'E_PATH');
    assert.deepEqual(all(t.dir), [], 'nothing written, including the valid first entry');
  } finally {
    t.cleanup();
  }
});

test('accepts an absolute path that is inside the root', () => {
  const t = tempDir();
  try {
    writeAll(t.dir, [{ path: join(t.dir, 'in.md'), content: 'x' }]);
    assert.equal(readFileSync(join(t.dir, 'in.md'), 'utf8'), 'x');
  } finally {
    t.cleanup();
  }
});

test('rejects duplicate targets and malformed entries', () => {
  const t = tempDir();
  try {
    assert.throws(() => writeAll(t.dir, [{ path: 'a.md', content: 'x' }, { path: './a.md', content: 'y' }]), (e) => e.code === 'E_PATH');
    assert.throws(() => writeAll(t.dir, [{ path: 'a.md', content: 5 }]), (e) => e.code === 'E_ARGS');
    assert.throws(() => writeAll(t.dir, 'nope'), (e) => e.code === 'E_ARGS');
  } finally {
    t.cleanup();
  }
});

test('a failed rename reports the changed files and leaves no temp files', () => {
  const t = tempDir();
  try {
    writeFileSync(join(t.dir, 'a.md'), 'old-a');
    mkdirSync(join(t.dir, 'blocked.md'));
    writeFileSync(join(t.dir, 'blocked.md', 'child'), 'x');
    writeFileSync(join(t.dir, 'c.md'), 'old-c');
    let caught;
    try {
      writeAll(t.dir, [
        { path: 'a.md', content: 'new-a' },
        { path: 'blocked.md', content: 'new-b' },
        { path: 'c.md', content: 'new-c' },
      ], { backup: true });
    } catch (err) {
      caught = err;
    }
    assert.ok(caught, 'expected a failure');
    assert.equal(caught.code, 'E_WRITE');
    assert.deepEqual(caught.details.changed, ['a.md']);
    assert.equal(caught.details.failed, 'blocked.md');
    assert.ok(caught.details.backups.includes('a.md.bak'));
    assert.equal(readFileSync(join(t.dir, 'a.md'), 'utf8'), 'new-a');
    assert.equal(readFileSync(join(t.dir, 'c.md'), 'utf8'), 'old-c');
    assert.equal(readFileSync(join(t.dir, 'a.md.bak'), 'utf8'), 'old-a');
    assert.equal(all(t.dir).some((p) => p.endsWith('.tmp')), false);
  } finally {
    t.cleanup();
  }
});

test('a failed temp write changes nothing', () => {
  const t = tempDir();
  try {
    writeFileSync(join(t.dir, 'file'), 'i am a file, not a directory');
    writeFileSync(join(t.dir, 'a.md'), 'old');
    assert.throws(
      () => writeAll(t.dir, [{ path: 'a.md', content: 'new' }, { path: 'file/child.md', content: 'x' }]),
      (e) => e.code === 'E_WRITE' && e.details.changed.length === 0,
    );
    assert.equal(readFileSync(join(t.dir, 'a.md'), 'utf8'), 'old');
    assert.equal(all(t.dir).some((p) => p.endsWith('.tmp')), false);
  } finally {
    t.cleanup();
  }
});

test('resolveInside returns an absolute path or throws E_PATH', () => {
  const t = tempDir();
  try {
    assert.equal(resolveInside(t.dir, 'a/b.md'), join(t.dir, 'a', 'b.md'));
    assert.throws(() => resolveInside(t.dir, '../x'), (e) => e.code === 'E_PATH');
  } finally {
    t.cleanup();
  }
});

test('an empty write set is a no-op', () => {
  const t = tempDir();
  try {
    assert.deepEqual(writeAll(t.dir, []), { written: [], created: [], backedUp: [], removed: [] });
  } finally {
    t.cleanup();
  }
});

test('a failed backup aborts before any file changes', () => {
  const t = tempDir();
  try {
    writeFileSync(join(t.dir, 'a.md'), 'old');
    mkdirSync(join(t.dir, 'a.md.bak')); // copyFile onto a directory fails
    assert.throws(
      () => writeAll(t.dir, [{ path: 'a.md', content: 'new' }], { backup: true }),
      (e) => e.code === 'E_WRITE' && e.details.failed === 'a.md' && e.details.changed.length === 0,
    );
    assert.equal(readFileSync(join(t.dir, 'a.md'), 'utf8'), 'old');
    assert.equal(all(t.dir).some((p) => p.endsWith('.tmp')), false);
  } finally {
    t.cleanup();
  }
});
