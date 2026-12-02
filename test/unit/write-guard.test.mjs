// Finding 6: one protocol-skew guard (cli/lib/guard.mjs) in front of every write command (section 21).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import finalize from '../../cli/commands/finalize-ids.mjs';
import init from '../../cli/commands/init.mjs';
import render from '../../cli/commands/render.mjs';
import tick from '../../cli/commands/tick.mjs';
import uninstall from '../../cli/commands/uninstall.mjs';
import upgrade from '../../cli/commands/upgrade.mjs';
import { assertWritable } from '../../cli/lib/guard.mjs';
import { loadProject } from '../../cli/lib/project.mjs';
import { fixture, tempCopy } from './_helpers.mjs';

const read = (dir, rel) => readFileSync(join(dir, ...rel.split('/')), 'utf8');
const write = (dir, rel, text) => writeFileSync(join(dir, ...rel.split('/')), text);

async function call(cmd, args, dir) {
  let out = '';
  let err = '';
  const code = await cmd.run(args, {
    cwd: dir, env: { PROMA_TODAY: '2026-12-09' }, stdout: (s) => { out += s; }, stderr: (s) => { err += s; },
  });
  return { code, out, err };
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

const withProtocol = (value) => (dir) => write(dir, 'proma/STATE.md', read(dir, 'proma/STATE.md').replace('protocol: 2.0', `protocol: ${value}`));
const withMarker = (value) => (dir) => write(dir, 'proma/PROTOCOL.md', read(dir, 'proma/PROTOCOL.md').replace(/^<!-- proma-protocol: \S+ -->/, `<!-- proma-protocol: ${value} -->`));
const BAD = [
  ['STATE protocol 2.5 (newer minor)', withProtocol('2.5')],
  ['STATE protocol 3.0 (newer major)', withProtocol('3.0')],
  ['STATE protocol banana (invalid)', withProtocol('banana')],
  ['vendored marker 2.5', withMarker('2.5')],
  ['vendored marker 3.0', withMarker('3.0')],
];

test('assertWritable passes a current or older-minor project and a missing protocol key, refuses the rest', () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  try {
    assertWritable(loadProject(dir));
    assertWritable(loadProject(dir), { version: '2.3', major: 2, minor: 3 });
    for (const [label, mutate] of BAD) {
      mutate(dir);
      assert.throws(() => assertWritable(loadProject(dir)), (e) => e.code === 'E_SKEW', label);
      write(dir, 'proma/STATE.md', read(fixture('v2-valid'), 'proma/STATE.md'));
      write(dir, 'proma/PROTOCOL.md', read(fixture('v2-valid'), 'proma/PROTOCOL.md'));
    }
  } finally { cleanup(); }
});

for (const [label, mutate] of BAD) {
  test(`tick refuses and writes nothing: ${label}`, async () => {
    const { dir, cleanup } = tempCopy(fixture('v2-valid'));
    try {
      mutate(dir);
      const before = snapshot(dir);
      const r = await call(tick, [], dir);
      assert.equal(r.code, 1, r.out);
      assert.match(r.err, /protocol/);
      assert.deepEqual(snapshot(dir), before);
    } finally { cleanup(); }
  });

  test(`render writes nothing but --check still reports: ${label}`, async () => {
    const { dir, cleanup } = tempCopy(fixture('v2-valid'));
    try {
      write(dir, 'proma/TODO.md', `${read(dir, 'proma/TODO.md')}\nstale\n`);
      mutate(dir);
      const before = snapshot(dir);
      const r = await call(render, [], dir);
      assert.equal(r.code, 1, r.out);
      assert.match(r.err, /protocol/);
      assert.deepEqual(snapshot(dir), before);
      assert.equal((await call(render, ['--check'], dir)).code, 1);
    } finally { cleanup(); }
  });
}

test('finalize-ids refuses a skewed project and writes nothing', async () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  try {
    write(dir, 'proma/BACKLOG.md', `${read(dir, 'proma/BACKLOG.md').trimEnd()}\n\n### TASK-feat-1 — Add queue\n- status: open\n- epic: EPIC-02\n- priority: high\n- blocked_by: none\n- opened: 2026-12-01\n`);
    withProtocol('3.0')(dir);
    const before = snapshot(dir);
    const r = await call(finalize, [], dir);
    assert.equal(r.code, 1, r.out);
    assert.match(r.err, /protocol/);
    assert.deepEqual(snapshot(dir), before);
  } finally { cleanup(); }
});

test('uninstall refuses a skewed project unless --purge; init --force refuses too', async () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  try {
    withProtocol('3.0')(dir);
    const before = snapshot(dir);
    const u = await call(uninstall, [], dir);
    assert.equal(u.code, 1, u.out);
    assert.match(u.err, /protocol/);
    const f = await call(init, ['App', '--force'], dir);
    assert.equal(f.code, 1, f.out);
    assert.match(f.err, /protocol/);
    assert.deepEqual(snapshot(dir), before);
    const p = await call(uninstall, ['--purge', '--yes'], dir);
    assert.equal(p.code, 0, p.err);
  } finally { cleanup(); }
});

test('upgrade runs check first and refuses on errors without writing', async () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  try {
    write(dir, 'proma/BACKLOG.md', read(dir, 'proma/BACKLOG.md').replace('- status: in_progress', '- status: banana'));
    const before = snapshot(dir);
    const r = await call(upgrade, [], dir);
    assert.equal(r.code, 1, r.out);
    assert.match(r.err, /proma check/);
    assert.deepEqual(snapshot(dir), before);
  } finally { cleanup(); }
});
