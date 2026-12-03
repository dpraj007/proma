// Write-safety regressions for tick: malformed terminal records, unreadable files, agent ids, output hygiene.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import tick from '../../cli/commands/tick.mjs';
import { planTick } from '../../cli/lib/tick.mjs';
import { loadProject } from '../../cli/lib/project.mjs';
import { cleanLine } from '../../cli/lib/text.mjs';
import { fixture, tempCopy } from './_helpers.mjs';

const io = (cwd, env = {}) => {
  const out = [];
  const err = [];
  return { io: { cwd, env: { PROMA_TODAY: '2026-12-09', ...env }, stdout: (s) => out.push(s), stderr: (s) => err.push(s) }, out, err };
};
const read = (dir, rel) => readFileSync(join(dir, ...rel.split('/')), 'utf8');
const write = (dir, rel, text) => writeFileSync(join(dir, ...rel.split('/')), text);

test('a malformed terminal record is skipped with a note and tick keeps going (finding 4)', async () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  try {
    const backlog = read(dir, 'proma/BACKLOG.md').replace('- outcome: Frame v1 frozen; layout documented in docs/packet.md.', '- outcome: ok\n- Bad Field Line');
    write(dir, 'proma/BACKLOG.md', backlog);
    const run = io(dir);
    assert.equal(await tick.run([], run.io), 0, run.err.join(''));
    const out = run.out.join('');
    assert.match(run.err.join(''), /warning: TASK-003 is terminal but malformed/);
    assert.doesNotMatch(out, /warning:/, 'warnings are not on stdout');
    assert.match(read(dir, 'proma/BACKLOG.md'), /### TASK-003 —/, 'the bad record stays in place');
    assert.match(out, /archived: TASK-008/, 'other records still move');
    assert.match(read(dir, 'proma/STATE.md'), /last_tick: 2026-12-09/);
  } finally { cleanup(); }
});

test('planTick names the malformed record in notes only once and does not throw', () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  try {
    write(dir, 'proma/BACKLOG.md', read(dir, 'proma/BACKLOG.md').replace('- opened: 2026-11-19\n', '- opened: 2026-11-19\n- nonsense line\n'));
    const plan = planTick(loadProject(dir), '2026-12-09', { agent: 'test/agent' });
    assert.equal(plan.warnings.join(' | ').split('TASK-003 is terminal but malformed').length, 2);
  } finally { cleanup(); }
});

const snapshot = (dir) => readdirSync(dir, { recursive: true }).map(String).sort().map((p) => {
  try {
    return `${p}=${readFileSync(join(dir, p), 'utf8')}`;
  } catch {
    return `${p}/`;
  }
});

test('an unreadable core file is reported and never recreated over (finding 9)', async () => {
  for (const rel of ['proma/BACKLOG.md', 'proma/LOG.md', 'proma/INBOX.md', 'proma/ROADMAP.md', 'proma/STATE.md']) {
    const { dir, cleanup } = tempCopy(fixture('v2-valid'));
    try {
      rmSync(join(dir, rel));
      mkdirSync(join(dir, rel)); // exists but cannot be read as a file
      const before = snapshot(dir);
      const run = io(dir);
      assert.equal(await tick.run([], run.io), 1, rel);
      assert.match(run.err.join(''), new RegExp(rel.replace('.', '\.')));
      assert.match(run.err.join(''), /cannot read/);
      assert.deepEqual(snapshot(dir), before, `nothing written when ${rel} is unreadable`);
    } finally { cleanup(); }
  }
});

test('an unreadable derived view is skipped with a note, the rest of the tick runs', async () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  try {
    rmSync(join(dir, 'proma/TODO.md'));
    mkdirSync(join(dir, 'proma/TODO.md'));
    const run = io(dir);
    assert.equal(await tick.run([], run.io), 0, run.err.join(''));
    assert.match(run.err.join(''), /warning: proma\/TODO\.md is unreadable/);
    assert.doesNotMatch(run.out.join(''), /warning:/);
    assert.match(read(dir, 'proma/STATE.md'), /last_tick: 2026-12-09/);
    assert.match(read(dir, 'proma/PROGRESS.md'), /As of 2026-12-09/);
  } finally { cleanup(); }
});

test('without --agent or PROMA_AGENT tick keeps the human last_agent but logs as proma-cli/<ver>', async () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  try {
    const run = io(dir);
    assert.equal(await tick.run([], run.io), 0, run.err.join(''));
    assert.match(read(dir, 'proma/STATE.md'), /last_agent: codex\/gpt-5\.5\n/);
    const log = read(dir, 'proma/LOG.md');
    assert.match(log, /\[proma-cli\/[^\]]+\] - tick — /);
  } finally { cleanup(); }
});

test('--agent and PROMA_AGENT still set last_agent and the LOG agent', async () => {
  for (const [args, env] of [[['--agent', 'claude-code/opus-5.5'], {}], [[], { PROMA_AGENT: 'claude-code/opus-5.5' }]]) {
    const { dir, cleanup } = tempCopy(fixture('v2-valid'));
    try {
      const run = io(dir, env);
      assert.equal(await tick.run(args, run.io), 0, run.err.join(''));
      assert.match(read(dir, 'proma/STATE.md'), /last_agent: claude-code\/opus-5\.5\n/);
      assert.match(read(dir, 'proma/LOG.md'), /\[claude-code\/opus-5\.5\] - tick — /);
    } finally { cleanup(); }
  }
});

test('planTick with no agent keeps last_agent and uses the default LOG agent', () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  try {
    const plan = planTick(loadProject(dir), '2026-12-09', {});
    const state = plan.changes.find((c) => c.path === 'proma/STATE.md').content;
    assert.match(state, /last_agent: codex\/gpt-5\.5/);
    assert.match(plan.changes.find((c) => c.path === 'proma/LOG.md').content, /\[proma-cli\/unknown\] - tick/);
  } finally { cleanup(); }
});

const ch = (...codes) => String.fromCharCode(...codes);
const ESC = ch(0x1b);
const BEL = ch(7);
const BIDI = ch(0x202e);
const ZWSP = ch(0x200b);

test('the summary strips control characters, collapses whitespace and caps the next-task title at 80 (finding 10a)', async () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  try {
    const evil = `${ESC}[2J${ESC}]0;pwned${BEL}  Tidy${ch(0)} ${ch(9)} the${BIDI}  ${'x'.repeat(200)}`;
    write(dir, 'proma/BACKLOG.md', read(dir, 'proma/BACKLOG.md').replace('Document uplink failure modes', evil));
    const run = io(dir);
    assert.equal(await tick.run([], run.io), 0, run.err.join(''));
    const out = run.out.join('');
    for (const bad of [ESC, BEL, BIDI, ch(0)]) assert.ok(!out.includes(bad), `no U+${bad.charCodeAt(0).toString(16)} reaches the terminal`);
    const line = out.split(ch(10)).find((l) => l.startsWith('next task: '));
    assert.match(line, /^next task: TASK-006 \(low\) \[2J \]0;pwned Tidy the x+…$/);
    assert.ok(line.slice('next task: TASK-006 (low) '.length).length <= 80);
  } finally { cleanup(); }
});

test('cleanLine: controls and zero-width characters, whitespace runs and the cap', () => {
  assert.equal(cleanLine(`a${ESC}[31m${ch(9)}b${ch(10, 10)}c${ZWSP}d`), 'a [31m b c d');
  assert.equal(cleanLine('x'.repeat(100), 80).length, 80);
  assert.equal(cleanLine('short', 80), 'short');
  const cut = cleanLine(String.fromCodePoint(0x1f600).repeat(90), 80);
  assert.equal([...cut].length, 80, 'cuts by character, never inside a surrogate pair');
});
