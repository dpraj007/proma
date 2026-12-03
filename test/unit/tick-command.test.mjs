import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import tick from '../../cli/commands/tick.mjs';
import { gitAvailable } from '../../cli/lib/git.mjs';
import { fixture, tempCopy, tempDir } from './_helpers.mjs';

function makeIo(cwd, env = {}) {
  const out = [];
  const err = [];
  return { io: { cwd, env: { PROMA_TODAY: '2026-12-09', ...env }, stdout: (s) => out.push(s), stderr: (s) => err.push(s) }, out, err };
}
const tree = (dir) => readdirSync(dir, { recursive: true }).sort();
const contents = (dir) => tree(dir).map((f) => {
  try {
    return readFileSync(join(dir, f), 'utf8');
  } catch {
    return '';
  }
});

test('command contract', () => {
  assert.equal(tick.name, 'tick');
  assert.equal(typeof tick.run, 'function');
  assert.match(tick.usage, /--dry-run/);
});

test('tick writes the changes and prints the summary', async () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  const { io, out } = makeIo(dir);
  assert.equal(await tick.run([], io), 0);
  assert.match(out.join(''), /Tick 2026-12-09: archived 4, flagged 4, healed 0/);
  assert.match(readFileSync(join(dir, 'proma/STATE.md'), 'utf8'), /last_tick: 2026-12-09/);
  assert.match(readFileSync(join(dir, 'proma/STATE.md'), 'utf8'), /last_agent: codex\/gpt-5\.5/, 'no --agent: the human last_agent is kept');
  assert.match(readFileSync(join(dir, 'proma/LOG.md'), 'utf8'), /\[proma-cli\/[^\]]+\] - tick/);
  assert.ok(existsSync(join(dir, 'proma/archive/2026-12.md')));
  cleanup();
});

test('--dry-run writes nothing and lists the files', async () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  const files = tree(dir);
  const before = contents(dir);
  const { io, out } = makeIo(dir);
  assert.equal(await tick.run(['--dry-run'], io), 0);
  assert.deepEqual(tree(dir), files);
  assert.deepEqual(contents(dir), before);
  assert.match(out.join(''), /dry run, would write:\n {2}proma\/BACKLOG\.md/);
  cleanup();
});

test('not due without --force prints "not due" and exits 0; --force runs', async () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  const same = makeIo(dir, { PROMA_TODAY: '2026-12-02' });
  const before = contents(dir);
  assert.equal(await tick.run([], same.io), 0);
  assert.match(same.out.join(''), /not due/);
  assert.deepEqual(contents(dir), before);
  const forced = makeIo(dir, { PROMA_TODAY: '2026-12-02' });
  assert.equal(await tick.run(['--force'], forced.io), 0);
  assert.match(readFileSync(join(dir, 'proma/STATE.md'), 'utf8'), /tick_count: 15/);
  cleanup();
});

test('--agent and PROMA_AGENT set the agent id; a bad id or flag exits 2', async () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  const a = makeIo(dir, { PROMA_AGENT: 'codex/gpt-5.5' });
  assert.equal(await tick.run([], a.io), 0);
  assert.match(readFileSync(join(dir, 'proma/STATE.md'), 'utf8'), /last_agent: codex\/gpt-5\.5/);
  const b = makeIo(dir);
  assert.equal(await tick.run(['--agent', 'NOPE', '--force'], b.io), 2);
  assert.match(b.err.join(''), /bad agent id/);
  const c = makeIo(dir);
  assert.equal(await tick.run(['--bogus'], c.io), 2);
  assert.match(c.err.join(''), /unknown option --bogus/);
  cleanup();
});

test('no proma/ directory exits 1; a corrupt STATE exits 1 without writing', async () => {
  const none = tempDir();
  const a = makeIo(none.dir);
  assert.equal(await tick.run([], a.io), 1);
  assert.match(a.err.join(''), /no ProMa project found/);
  none.cleanup();
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  writeFileSync(join(dir, 'proma/STATE.md'), '# nothing\n');
  const before = contents(dir);
  const b = makeIo(dir);
  assert.equal(await tick.run([], b.io), 1);
  assert.match(b.err.join(''), /frontmatter/);
  assert.deepEqual(contents(dir), before);
  cleanup();
});

test('tick never runs git: a fresh repo stays without commits and nothing is staged', { skip: !gitAvailable() }, async () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  execFileSync('git', ['init', '-q'], { cwd: dir });
  const { io } = makeIo(dir);
  assert.equal(await tick.run([], io), 0);
  assert.throws(() => execFileSync('git', ['rev-parse', '--verify', 'HEAD'], { cwd: dir, stdio: 'pipe' }));
  assert.equal(execFileSync('git', ['diff', '--cached', '--name-only'], { cwd: dir }).toString(), '');
  cleanup();
});

test('tick works from a subdirectory of the project', async () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  const { io } = makeIo(join(dir, 'proma', 'decisions'));
  assert.equal(await tick.run([], io), 0);
  assert.match(readFileSync(join(dir, 'proma/STATE.md'), 'utf8'), /last_tick: 2026-12-09/);
  cleanup();
});
