import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import render from '../../cli/commands/render.mjs';
import { fixture, tempCopy } from './_helpers.mjs';

const capture = (cwd) => {
  const buf = { out: '', err: '' };
  const io = { cwd, env: {}, stdout: (s) => { buf.out += s; }, stderr: (s) => { buf.err += s; } };
  return { buf, io };
};

test('render --check passes on a fresh project and writes nothing', async () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  try {
    const before = readFileSync(join(dir, 'proma', 'TODO.md'));
    const { buf, io } = capture(dir);
    assert.equal(await render.run(['--check'], io), 0);
    assert.match(buf.out, /up to date/);
    assert.deepEqual(readFileSync(join(dir, 'proma', 'TODO.md')), before);
  } finally {
    cleanup();
  }
});

test('render --check fails on a stale view; render then fixes it', async () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  try {
    const todo = join(dir, 'proma', 'TODO.md');
    const fresh = readFileSync(todo, 'utf8');
    writeFileSync(todo, `${fresh}\nhand edit\n`);
    const stale = capture(dir);
    assert.equal(await render.run(['--check'], stale.io), 1);
    assert.match(stale.buf.out, /proma\/TODO\.md is stale/);
    const fix = capture(dir);
    assert.equal(await render.run([], fix.io), 0);
    assert.match(fix.buf.out, /proma\/TODO\.md/);
    assert.equal(readFileSync(todo, 'utf8'), fresh);
  } finally {
    cleanup();
  }
});

test('render recreates missing views and honours --root', async () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  try {
    rmSync(join(dir, 'proma', 'PROGRESS.md'));
    const { io } = capture(join(dir, 'proma'));
    assert.equal(await render.run(['--root', dir], io), 0);
    assert.ok(existsSync(join(dir, 'proma', 'PROGRESS.md')));
  } finally {
    cleanup();
  }
});

test('render preserves a CRLF view file line endings', async () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  try {
    const todo = join(dir, 'proma', 'TODO.md');
    const lf = readFileSync(todo, 'utf8');
    writeFileSync(todo, `${lf}x\n`.replace(/\n/g, '\r\n'));
    assert.equal(await render.run([], capture(dir).io), 0);
    assert.equal(readFileSync(todo, 'utf8'), lf.replace(/\n/g, '\r\n'));
  } finally {
    cleanup();
  }
});

test('render without a proma/ directory exits 1 with guidance', async () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  try {
    rmSync(join(dir, 'proma'), { recursive: true });
    const { buf, io } = capture(dir);
    assert.equal(await render.run([], io), 1);
    assert.match(buf.err, /no proma\/STATE\.md/);
  } finally {
    cleanup();
  }
});

test('render rejects unknown options with exit 2', async () => {
  const { buf, io } = capture(fixture('v2-valid'));
  assert.equal(await render.run(['--bogus'], io), 2);
  assert.match(buf.err, /unknown option --bogus/);
});
