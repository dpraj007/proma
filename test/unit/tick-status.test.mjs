import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import tickStatus from '../../cli/commands/tick-status.mjs';
import { fixture, tempCopy, tempDir } from './_helpers.mjs';

function makeIo(cwd, today) {
  const out = [];
  const err = [];
  return { io: { cwd, env: { PROMA_TODAY: today }, stdout: (s) => out.push(s), stderr: (s) => err.push(s) }, out, err };
}

test('fresh on the day of the last tick: exit 0, one line', async () => {
  const { io, out } = makeIo(fixture('v2-valid'), '2026-12-02');
  assert.equal(await tickStatus.run([], io), 0);
  assert.equal(out.join('').trim().split('\n').length, 1);
  assert.match(out.join(''), /fresh.*2026-12-02/);
});

test('overdue the next day: exit 1 with a one-line message', async () => {
  const { io, out } = makeIo(fixture('v2-valid'), '2026-12-03');
  assert.equal(await tickStatus.run([], io), 1);
  assert.equal(out.join('').trim().split('\n').length, 1);
  assert.match(out.join(''), /overdue.*2026-12-02.*2026-12-03/);
});

test('a missing STATE.md counts as overdue', async () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  rmSync(join(dir, 'proma', 'STATE.md'));
  const { io, out } = makeIo(dir, '2026-12-03');
  assert.equal(await tickStatus.run([], io), 1);
  assert.match(out.join(''), /last_tick unknown/);
  cleanup();
});

test('no proma/ directory: exit 2', async () => {
  const { dir, cleanup } = tempDir();
  const { io, err } = makeIo(dir, '2026-12-03');
  assert.equal(await tickStatus.run([], io), 2);
  assert.match(err.join(''), /no proma/);
  cleanup();
});

test('command contract', () => {
  assert.equal(tickStatus.name, 'tick-status');
  assert.equal(typeof tickStatus.summary, 'string');
});
