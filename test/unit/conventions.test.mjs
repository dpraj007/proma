// Command conventions shared by every command: root discovery, --root, argument parsing, exit codes,
// streams. See "Command conventions" in cli/lib/README.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { main } from '../../cli/proma.mjs';
import { fixture, tempCopy, tempDir } from './_helpers.mjs';

const ENV = { PROMA_TODAY: '2026-12-09', PROMA_AGENT: 'test/agent' };

async function proma(args, cwd, env = {}, stdin) {
  const buf = { out: '', err: '', code: null };
  const io = { cwd, env: { ...ENV, ...env }, stdout: (s) => { buf.out += s; }, stderr: (s) => { buf.err += s; } };
  if (stdin !== undefined) io.stdin = stdin;
  buf.code = await main(args, io);
  return buf;
}

function snapshot(dir, rel = '') {
  const entries = {};
  for (const name of readdirSync(join(dir, rel))) {
    const r = rel ? `${rel}/${name}` : name;
    if (statSync(join(dir, r)).isDirectory()) Object.assign(entries, snapshot(dir, r));
    else entries[r] = readFileSync(join(dir, r), 'utf8');
  }
  return entries;
}

function project() {
  const t = tempCopy(fixture('v2-valid'));
  const sub = join(t.dir, 'src', 'deep');
  mkdirSync(sub, { recursive: true });
  return { ...t, sub };
}

test('read-only commands find the project from a subdirectory', async () => {
  const p = project();
  try {
    for (const [name, args] of [['check', []], ['render', ['--check']], ['next-id', ['TASK']], ['finalize-ids', ['--dry-run']]]) {
      const r = await proma([name, ...args], p.sub, { PROMA_TODAY: '2026-12-02' });
      assert.equal(r.code, 0, `${name}: ${r.err}`);
    }
    const status = await proma(['tick-status'], p.sub, { PROMA_TODAY: '2026-12-02' });
    assert.equal(status.code, 0, status.err);
    assert.match(status.out, /tick fresh/);
  } finally {
    p.cleanup();
  }
});

test('tick, render and hook work from a subdirectory', async () => {
  const p = project();
  try {
    const tick = await proma(['tick'], p.sub);
    assert.equal(tick.code, 0, tick.err);
    assert.match(readFileSync(join(p.dir, 'proma', 'STATE.md'), 'utf8'), /last_tick: 2026-12-09/);
    assert.equal(existsSync(join(p.sub, 'proma')), false, 'nothing is created next to the cwd');
    const render = await proma(['render'], p.sub);
    assert.equal(render.code, 0, render.err);
    const hook = await proma(['hook', 'session-start'], p.sub, {}, '');
    assert.equal(hook.code, 0, hook.err);
    assert.match(hook.out, /ProMa: /);
  } finally {
    p.cleanup();
  }
});

test('upgrade and uninstall work from a subdirectory', async () => {
  const p = project();
  try {
    const up = await proma(['upgrade'], p.sub);
    assert.equal(up.code, 0, up.err);
    assert.equal(existsSync(join(p.sub, 'proma')), false);
    const un = await proma(['uninstall'], p.sub);
    assert.equal(un.code, 0, un.err);
    assert.equal(existsSync(join(p.dir, 'proma', 'STATE.md')), true, 'state is kept');
  } finally {
    p.cleanup();
  }
});

test('--root works for every command, from an unrelated directory', async () => {
  const p = project();
  const elsewhere = tempDir();
  try {
    const calls = [
      ['check', []], ['render', ['--check']], ['next-id', ['TASK']], ['finalize-ids', ['--dry-run']],
      ['tick', ['--dry-run']], ['tick-status', []], ['upgrade', []], ['uninstall', []],
    ];
    for (const [name, args] of calls) {
      const r = await proma([name, ...args, '--root', p.dir], elsewhere.dir, { PROMA_TODAY: '2026-12-02' });
      assert.equal(r.code, 0, `${name}: ${r.err}`);
    }
    const hook = await proma(['hook', 'session-start', '--root', p.dir], elsewhere.dir, {}, '');
    assert.equal(hook.code, 0);
    assert.match(hook.out, /ProMa: /);
    assert.deepEqual(snapshot(elsewhere.dir), {}, 'nothing is written to the cwd');
  } finally {
    p.cleanup();
    elsewhere.cleanup();
  }
});

test('a relative --root resolves against the cwd', async () => {
  const p = project();
  try {
    const r = await proma(['next-id', 'TASK', '--root', relative(p.sub, p.dir)], p.sub);
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /^TASK-\d+\n$/);
  } finally {
    p.cleanup();
  }
});

test('init refuses to nest inside an existing project unless --nested is given', async () => {
  const p = project();
  try {
    const before = snapshot(p.dir);
    const refused = await proma(['init', 'inner'], p.sub);
    assert.equal(refused.code, 1);
    assert.match(refused.err, /already a ProMa project/);
    assert.match(refused.err, /--nested/);
    assert.deepEqual(snapshot(p.dir), before, 'a refusal writes nothing');
    const viaRoot = await proma(['init', 'inner', '--root', p.sub], p.dir);
    assert.equal(viaRoot.code, 1, 'the check follows --root, not the cwd');
    const nested = await proma(['init', 'inner', '--nested'], p.sub);
    assert.equal(nested.code, 0, nested.err);
    assert.equal(existsSync(join(p.sub, 'proma', 'STATE.md')), true);
    assert.deepEqual(Object.keys(snapshot(p.dir)).filter((f) => !f.startsWith('src/')), Object.keys(before), 'the outer project is untouched');
  } finally {
    p.cleanup();
  }
});

test('init targets --root or the cwd and never walks up', async () => {
  const t = tempDir();
  try {
    const sub = join(t.dir, 'pkg');
    mkdirSync(sub);
    const here = await proma(['init'], sub);
    assert.equal(here.code, 0, here.err);
    assert.equal(existsSync(join(sub, 'proma', 'STATE.md')), true);
    assert.equal(existsSync(join(t.dir, 'proma')), false);
    const other = join(t.dir, 'other');
    mkdirSync(other);
    const viaRoot = await proma(['init', '--root', 'other'], t.dir);
    assert.equal(viaRoot.code, 0, viaRoot.err);
    assert.equal(existsSync(join(other, 'proma', 'STATE.md')), true);
    const again = await proma(['init'], sub);
    assert.equal(again.code, 1, 'an existing project is refused (exit 1)');
  } finally {
    t.cleanup();
  }
});

test('commands that take no positionals reject them with exit 2', async () => {
  const p = project();
  try {
    for (const name of ['check', 'render', 'tick', 'tick-status', 'finalize-ids', 'upgrade', 'uninstall']) {
      const before = snapshot(p.dir);
      const r = await proma([name, 'stray'], p.dir);
      assert.equal(r.code, 2, name);
      assert.match(r.err, new RegExp(`^proma ${name}: unexpected argument stray\\n`));
      assert.deepEqual(snapshot(p.dir), before, `${name} wrote nothing`);
    }
    assert.equal((await proma(['next-id', 'TASK', 'IN'], p.dir)).code, 2);
    assert.equal((await proma(['hook', 'session-start', 'extra'], p.dir, {}, '')).code, 2);
  } finally {
    p.cleanup();
  }
});

test('a value option never swallows a following flag', async () => {
  const p = project();
  try {
    const before = snapshot(p.dir);
    const tick = await proma(['tick', '--agent', '--force'], p.dir);
    assert.equal(tick.code, 2);
    assert.match(tick.err, /option --agent needs a value/);
    for (const [name, args] of [['check', ['--root', '--json']], ['render', ['--root', '--check']], ['finalize-ids', ['--agent', '--dry-run']]]) {
      assert.equal((await proma([name, ...args], p.dir)).code, 2, name);
    }
    assert.deepEqual(snapshot(p.dir), before);
  } finally {
    p.cleanup();
  }
});

test('--opt=value works for every value option', async () => {
  const p = project();
  const elsewhere = tempDir();
  try {
    assert.equal((await proma(['check', `--root=${p.dir}`], elsewhere.dir)).code, 0);
    assert.equal((await proma(['tick', `--root=${p.dir}`, '--agent=test/x', '--dry-run'], elsewhere.dir)).code, 0);
  } finally {
    p.cleanup();
    elsewhere.cleanup();
  }
});

test('unknown options are usage errors (exit 2) for every command', async () => {
  const p = project();
  try {
    for (const name of ['init', 'check', 'render', 'tick', 'tick-status', 'next-id', 'hook', 'finalize-ids', 'upgrade', 'uninstall']) {
      const args = name === 'hook' ? ['session-start', '--bogus'] : name === 'next-id' ? ['TASK', '--bogus'] : ['--bogus'];
      const r = await proma([name, ...args], p.dir);
      assert.equal(r.code, 2, name);
      assert.match(r.err, /unknown option --bogus/, name);
    }
  } finally {
    p.cleanup();
  }
});

test('no project: exit 1 everywhere, except tick-status (exit 2: scripts tell "overdue" from "not a project")', async () => {
  const t = tempDir();
  try {
    const cases = [
      ['check', []], ['render', []], ['tick', []], ['next-id', ['TASK']], ['finalize-ids', []], ['upgrade', []],
    ];
    for (const [name, args] of cases) {
      const r = await proma([name, ...args], t.dir);
      assert.equal(r.code, 1, name);
      assert.match(r.err, /no ProMa project found/, name);
      assert.equal(r.out, '', `${name} prints nothing on stdout`);
    }
    const status = await proma(['tick-status'], t.dir);
    assert.equal(status.code, 2);
    assert.match(status.err, /no ProMa project found/);
    const hook = await proma(['hook', 'session-start'], t.dir, {}, '');
    assert.equal(hook.code, 0, 'a hook never fails a session');
    assert.equal(hook.out, '');
  } finally {
    t.cleanup();
  }
});

test('needs-attention outcomes are exit 1: overdue tick, stale view, check errors, existing project', async () => {
  const live = tempCopy(fixture('v2-valid'));
  const stale = tempCopy(fixture('v2-invalid', 'stale-view'));
  const bad = tempCopy(fixture('v2-invalid', 'bad-enum'));
  try {
    assert.equal((await proma(['tick-status'], live.dir, { PROMA_TODAY: '2026-12-09' })).code, 1);
    assert.equal((await proma(['render', '--check'], stale.dir)).code, 1);
    assert.equal((await proma(['check'], bad.dir)).code, 1);
    const again = await proma(['init'], live.dir);
    assert.equal(again.code, 1);
    assert.match(again.err, /already exists/);
  } finally {
    live.cleanup();
    stale.cleanup();
    bad.cleanup();
  }
});

test('streams: init prints its file list on stdout, notes and warnings on stderr', async () => {
  const noGit = tempDir();
  try {
    const r = await proma(['init', 'demo', '--pre-commit'], noGit.dir);
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /created +proma\/STATE\.md/);
    assert.match(r.err, /proma check/, 'the hook snippet note goes to stderr');
    assert.doesNotMatch(r.out, /proma check/);
  } finally {
    noGit.cleanup();
  }
});

test('streams: next-id prints only the ID on stdout; errors stay off stdout', async () => {
  const p = project();
  try {
    const ok = await proma(['next-id', 'TASK'], p.dir);
    assert.match(ok.out, /^TASK-\d+\n$/);
    assert.equal(ok.err, '');
    const bad = await proma(['next-id', 'EPIC', '--provisional'], p.dir);
    assert.equal(bad.code, 2, 'a prefix that cannot be provisional is a usage error');
    assert.equal(bad.out, '');
    assert.match(bad.err, /no provisional IDs/);
  } finally {
    p.cleanup();
  }
});
