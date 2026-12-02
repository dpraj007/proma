import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import nextIdCmd from '../../cli/commands/next-id.mjs';
import { gitAvailable } from '../../cli/lib/git.mjs';
import { fixture, tempCopy, tempDir } from './_helpers.mjs';

function makeIo(cwd) {
  const out = [];
  const err = [];
  return { io: { cwd, env: {}, stdout: (s) => out.push(s), stderr: (s) => err.push(s) }, out, err };
}

test('prints the next final ID for each prefix', async () => {
  for (const [prefix, expected] of [['TASK', 'TASK-009'], ['IN', 'IN-008'], ['ADR', 'ADR-002'], ['EPIC', 'EPIC-04'], ['task', 'TASK-009']]) {
    const { io, out } = makeIo(fixture('v2-valid'));
    assert.equal(await nextIdCmd.run([prefix], io), 0);
    assert.equal(out.join(''), `${expected}\n`);
  }
});

test('a bad or missing prefix exits 2 with usage on stderr', async () => {
  for (const args of [['BOGUS'], [], ['TASK', 'IN'], ['OBS']]) {
    const { io, out, err } = makeIo(fixture('v2-valid'));
    assert.equal(await nextIdCmd.run(args, io), 2);
    assert.equal(out.join(''), '');
    assert.match(err.join(''), /Usage: proma next-id/);
  }
});

test('--provisional outside a git repo uses the bot slug', async () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  const { io, out } = makeIo(dir);
  assert.equal(await nextIdCmd.run(['TASK', '--provisional'], io), 0);
  assert.equal(out.join(''), 'TASK-bot-1\n');
  cleanup();
});

test('--provisional derives the slug from the branch', { skip: !gitAvailable() }, async () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  execFileSync('git', ['init', '-q', '-b', 'jules/Fix-Uplink_2'], { cwd: dir });
  const first = makeIo(dir);
  assert.equal(await nextIdCmd.run(['--provisional', 'IN'], first.io), 0);
  assert.equal(first.out.join(''), 'IN-fixuplink2-1\n');
  cleanup();
});

test('--provisional EPIC is rejected (exit 2); no project is exit 1', async () => {
  const { io, err } = makeIo(fixture('v2-valid'));
  assert.equal(await nextIdCmd.run(['EPIC', '--provisional'], io), 2);
  assert.match(err.join(''), /no provisional IDs/);
  const none = tempDir();
  const b = makeIo(none.dir);
  assert.equal(await nextIdCmd.run(['TASK'], b.io), 1);
  assert.match(b.err.join(''), /no ProMa project found/);
  none.cleanup();
});

test('command contract', () => {
  assert.equal(nextIdCmd.name, 'next-id');
  assert.match(nextIdCmd.usage, /--provisional/);
});
