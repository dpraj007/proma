// Finding 3: symlinks and junctions. Directory junctions work unprivileged on Windows;
// file symlinks need a privilege there, so those tests skip themselves on EPERM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import init from '../../cli/commands/init.mjs';
import tick from '../../cli/commands/tick.mjs';
import uninstall from '../../cli/commands/uninstall.mjs';
import { writeAll } from '../../cli/lib/fsx.mjs';
import { linkVerdict, shippedBlock } from '../../cli/lib/inject.mjs';
import { fixture, tempCopy, tempDir } from './_helpers.mjs';

const BLOCK = shippedBlock();
const read = (dir, rel) => readFileSync(join(dir, ...rel.split('/')), 'utf8');

async function call(cmd, args, dir, env = {}) {
  let out = '';
  let err = '';
  const code = await cmd.run(args, {
    cwd: dir, env: { PROMA_TODAY: '2026-12-09', ...env }, stdout: (s) => { out += s; }, stderr: (s) => { err += s; },
  });
  return { code, out, err };
}

/** Make a directory link (a junction on Windows); returns false when the platform refuses. */
function linkDir(target, path) {
  try {
    symlinkSync(target, path, 'junction');
    return true;
  } catch (err) {
    if (err.code === 'EPERM' || err.code === 'EACCES') return false;
    throw err;
  }
}

/** Make a file symlink; returns false on EPERM (unprivileged Windows). */
function linkFile(target, path) {
  try {
    symlinkSync(target, path, 'file');
    return true;
  } catch (err) {
    if (err.code === 'EPERM' || err.code === 'EACCES') return false;
    throw err;
  }
}

test('tick refuses to write through a junction proma/archive -> outside the repo (security)', async () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  const outside = tempDir();
  try {
    const arch = join(dir, 'proma', 'archive');
    const saved = readdirSync(arch);
    for (const f of saved) writeFileSync(join(outside.dir, f), readFileSync(join(arch, f)));
    rmSync(arch, { recursive: true, force: true });
    if (!linkDir(outside.dir, arch)) return;
    const before = readdirSync(outside.dir).sort();
    const r = await call(tick, [], dir);
    assert.equal(r.code, 1, r.out);
    assert.match(r.err, /symlink/i);
    assert.deepEqual(readdirSync(outside.dir).sort(), before, 'nothing written outside the repo');
    assert.match(read(dir, 'proma/STATE.md'), /last_tick: 2026-12-02/, 'STATE is not bumped');
  } finally { cleanup(); outside.cleanup(); }
});

test('a symlinked proma/ is refused for writes even when it points inside the repo', () => {
  const { dir, cleanup } = tempDir();
  try {
    mkdirSync(join(dir, 'real'));
    if (!linkDir(join(dir, 'real'), join(dir, 'proma'))) return;
    assert.throws(() => writeAll(dir, [{ path: 'proma/STATE.md', content: 'x' }]), (e) => e.code === 'E_PATH' && /symlink/.test(e.message));
    assert.deepEqual(readdirSync(join(dir, 'real')), []);
  } finally { cleanup(); }
});

test('a linked directory outside proma/ is followed only while it stays inside the repo', () => {
  const { dir, cleanup } = tempDir();
  const outside = tempDir();
  try {
    mkdirSync(join(dir, 'realdocs'));
    if (!linkDir(join(dir, 'realdocs'), join(dir, 'docs'))) return;
    writeAll(dir, [{ path: 'docs/a.md', content: 'inside' }]);
    assert.equal(read(dir, 'realdocs/a.md'), 'inside');
    assert.ok(lstatSync(join(dir, 'docs')).isSymbolicLink(), 'the link itself is kept');
    linkDir(outside.dir, join(dir, 'leak'));
    assert.throws(() => writeAll(dir, [{ path: 'leak/a.md', content: 'x' }]), (e) => e.code === 'E_PATH' && /leaves the project root/.test(e.message));
    assert.deepEqual(readdirSync(outside.dir), []);
  } finally { cleanup(); outside.cleanup(); }
});

test('uninstall --purge never follows a symlinked proma/ or a symlinked subdirectory', async () => {
  const { dir, cleanup } = tempDir();
  const outside = tempDir();
  try {
    await call(init, ['App'], dir);
    writeFileSync(join(outside.dir, 'precious.md'), 'keep me');
    if (!linkDir(outside.dir, join(dir, 'proma', 'archive'))) return;
    const r = await call(uninstall, ['--purge', '--yes'], dir);
    assert.equal(existsSync(join(outside.dir, 'precious.md')), true, 'the link target is untouched');
    assert.equal(read(outside.dir, 'precious.md'), 'keep me');
    assert.match(r.err + r.out, /symlink/i);
  } finally { cleanup(); outside.cleanup(); }
});

test('uninstall --purge refuses a symlinked proma/ and deletes nothing', async () => {
  const { dir, cleanup } = tempDir();
  const real = tempDir();
  try {
    await call(init, ['App'], real.dir);
    const proma = join(real.dir, 'proma');
    if (!linkDir(proma, join(dir, 'proma'))) return;
    const before = readdirSync(proma).sort();
    const r = await call(uninstall, ['--purge', '--yes'], dir);
    assert.notEqual(r.code, 0);
    assert.deepEqual(readdirSync(proma).sort(), before);
  } finally { cleanup(); real.cleanup(); }
});

test('CLAUDE.md -> AGENTS.md stays a symlink: init treats it as the existing import (no-op)', async (t) => {
  const { dir, cleanup } = tempDir();
  try {
    writeFileSync(join(dir, 'AGENTS.md'), '# Repo\n\nrules\n');
    if (!linkFile('AGENTS.md', join(dir, 'CLAUDE.md'))) return t.skip('file symlinks need a privilege on this machine');
    const r = await call(init, ['App', '--claude'], dir);
    assert.equal(r.code, 0, r.err);
    assert.ok(lstatSync(join(dir, 'CLAUDE.md')).isSymbolicLink(), 'CLAUDE.md is still a link');
    const agents = read(dir, 'AGENTS.md');
    assert.ok(agents.includes(BLOCK), 'the block is in AGENTS.md');
    assert.ok(!agents.split('\n').includes('@AGENTS.md'), 'no self import written into AGENTS.md');
    const u = await call(uninstall, [], dir);
    assert.equal(u.code, 0, u.err);
    assert.ok(lstatSync(join(dir, 'CLAUDE.md')).isSymbolicLink());
    assert.equal(read(dir, 'AGENTS.md'), '# Repo\n\nrules\n');
  } finally { cleanup(); }
});

test('a linked CLAUDE.md pointing elsewhere inside the repo is written through, not replaced', async (t) => {
  const { dir, cleanup } = tempDir();
  try {
    mkdirSync(join(dir, 'docs'));
    writeFileSync(join(dir, 'docs', 'CLAUDE.md'), 'prose\n');
    if (!linkFile(join('docs', 'CLAUDE.md'), join(dir, 'CLAUDE.md'))) return t.skip('file symlinks need a privilege on this machine');
    const r = await call(init, ['App', '--claude'], dir);
    assert.equal(r.code, 0, r.err);
    assert.ok(lstatSync(join(dir, 'CLAUDE.md')).isSymbolicLink());
    assert.match(read(dir, 'docs/CLAUDE.md'), /^prose\n@AGENTS\.md\n$/);
  } finally { cleanup(); }
});

test('linkVerdict: a link to AGENTS.md is a no-op note, a link out of the repo a warning, other links write through', () => {
  const regular = { link: false };
  assert.equal(linkVerdict('CLAUDE.md', regular, false), null);
  assert.match(linkVerdict('CLAUDE.md', { link: true, inside: true, real: '/r/AGENTS.md' }, true).note, /symlink to AGENTS\.md/);
  assert.match(linkVerdict('CLAUDE.md', { link: true, inside: false, real: '/x/CLAUDE.md' }, false).warning, /leaves the project/);
  assert.match(linkVerdict('CLAUDE.md', { link: true, inside: false, real: null }, false).warning, /leaves the project/);
  assert.equal(linkVerdict('CLAUDE.md', { link: true, inside: true, real: '/r/docs/CLAUDE.md' }, false), null);
});
