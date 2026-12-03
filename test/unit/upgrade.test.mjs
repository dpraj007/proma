// `proma upgrade`: re-vendor PROTOCOL.md, refresh the block, refuse newer or v1 projects.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import init from '../../cli/commands/init.mjs';
import upgrade from '../../cli/commands/upgrade.mjs';
import { main } from '../../cli/proma.mjs';
import { planUpgrade } from '../../cli/lib/upgrade.mjs';
import { shippedBlock } from '../../cli/lib/inject.mjs';
import { tempDir, tempCopy, writeTree, fixture, PROTOCOL_PATH } from './_helpers.mjs';

const BLOCK = shippedBlock();
const SHIPPED = readFileSync(PROTOCOL_PATH, 'utf8').replace(/\r\n/g, '\n');

async function call(cmd, args, dir, env = {}) {
  let out = '';
  let err = '';
  const code = await cmd.run(args, { cwd: dir, env: { PROMA_TODAY: '2026-12-02', ...env }, stdout: (s) => { out += s; }, stderr: (s) => { err += s; } });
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

const read = (dir, rel) => readFileSync(join(dir, ...rel.split('/')), 'utf8');

async function fresh() {
  const t = tempDir();
  await call(init, ['App'], t.dir);
  return t;
}

test('module contract', () => {
  assert.equal(upgrade.name, 'upgrade');
  assert.equal(typeof upgrade.summary, 'string');
  assert.equal(typeof upgrade.usage, 'string');
});

test('upgrade right after init is a no-op, twice', async () => {
  const { dir, cleanup } = await fresh();
  try {
    const before = snapshot(dir);
    for (let i = 0; i < 2; i += 1) {
      const r = await call(upgrade, [], dir);
      assert.equal(r.code, 0, r.err);
      assert.match(r.out, /nothing to change/);
      assert.deepEqual(snapshot(dir), before);
    }
  } finally { cleanup(); }
});

test('upgrade restores a tampered or old vendored PROTOCOL.md and keeps state files', async () => {
  const { dir, cleanup } = await fresh();
  try {
    writeTree(dir, { 'proma/PROTOCOL.md': '<!-- proma-protocol: 2.0 -->\r\nlocally edited\r\n' });
    const state = read(dir, 'proma/STATE.md');
    const r = await call(upgrade, [], dir);
    assert.equal(r.code, 0, r.err);
    assert.equal(read(dir, 'proma/PROTOCOL.md'), SHIPPED);
    assert.equal(read(dir, 'proma/STATE.md'), state);
    assert.match(r.out, /modified proma\/PROTOCOL\.md/);
    assert.equal(existsSync(join(dir, 'proma', 'PROTOCOL.md.bak')), false);
  } finally { cleanup(); }
});

test('upgrade recreates a missing PROTOCOL.md and AGENTS.md', async () => {
  const { dir, cleanup } = await fresh();
  try {
    unlinkSync(join(dir, 'proma', 'PROTOCOL.md'));
    unlinkSync(join(dir, 'AGENTS.md'));
    const r = await call(upgrade, [], dir);
    assert.equal(r.code, 0, r.err);
    assert.equal(read(dir, 'proma/PROTOCOL.md'), SHIPPED);
    assert.equal(read(dir, 'AGENTS.md'), `${BLOCK}\n`);
  } finally { cleanup(); }
});

test('upgrade replaces a v1 block in AGENTS.md in place (original under proma/.backup/) and reports hand edits', async () => {
  const { dir, cleanup } = await fresh();
  try {
    const v1 = readFileSync(fixture('v1-clean', 'CLAUDE.md'), 'utf8');
    writeTree(dir, { 'AGENTS.md': v1 });
    const r = await call(upgrade, [], dir);
    assert.equal(r.code, 0, r.err);
    assert.ok(read(dir, 'AGENTS.md').includes('<!-- PROMA:START v2 -->'));
    assert.ok(read(dir, 'AGENTS.md').includes('## Notes for humans'));
    const names = readdirSync(join(dir, 'proma', '.backup'));
    assert.equal(names.length, 1);
    assert.equal(read(dir, `proma/.backup/${names[0]}/AGENTS.md`), v1);
    assert.equal(existsSync(join(dir, 'AGENTS.md.bak')), false);
    const edited = `${BLOCK.replace('Every session', 'Each session')}\n`;
    writeTree(dir, { 'AGENTS.md': edited });
    const r2 = await call(upgrade, [], dir);
    assert.equal(r2.code, 0, r2.err);
    assert.equal(read(dir, 'AGENTS.md'), edited);
    assert.equal(read(dir, 'AGENTS.md.proma-new'), `${BLOCK}\n`);
    assert.match(r2.out, /proma-new/);
  } finally { cleanup(); }
});

test('upgrade works on the v2-valid fixture and is then idempotent', async () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  try {
    const r = await call(upgrade, [], dir);
    assert.equal(r.code, 0, r.err);
    assert.equal(read(dir, 'proma/PROTOCOL.md'), SHIPPED);
    const after = snapshot(dir);
    const again = await call(upgrade, [], dir);
    assert.match(again.out, /nothing to change/);
    assert.deepEqual(snapshot(dir), after);
  } finally { cleanup(); }
});

test('a v1 project (no protocol: in STATE) is refused with a pointer to migrate', async () => {
  const { dir, cleanup } = tempCopy(fixture('v1-clean'));
  try {
    const before = snapshot(dir);
    const r = await call(upgrade, [], dir);
    assert.equal(r.code, 1);
    assert.match(r.err, /proma migrate/);
    assert.deepEqual(snapshot(dir), before);
  } finally { cleanup(); }
});

test('no proma/STATE.md: exit 1 and a pointer to init', async () => {
  const { dir, cleanup } = tempDir();
  try {
    const r = await call(upgrade, [], dir);
    assert.equal(r.code, 1);
    assert.match(r.err, /proma init/);
  } finally { cleanup(); }
});

test('a newer protocol MAJOR (STATE or vendored copy) is refused and nothing is written', async () => {
  for (const mutate of [
    (d) => writeTree(d, { 'proma/STATE.md': read(d, 'proma/STATE.md').replace('protocol: 2.0', 'protocol: 3.0') }),
    (d) => writeTree(d, { 'proma/PROTOCOL.md': '<!-- proma-protocol: 3.1 -->\n# future\n' }),
  ]) {
    const { dir, cleanup } = await fresh();
    try {
      mutate(dir);
      const before = snapshot(dir);
      const r = await call(upgrade, [], dir);
      assert.equal(r.code, 1);
      assert.match(r.err, /newer/);
      assert.deepEqual(snapshot(dir), before);
    } finally { cleanup(); }
  }
});

test('a newer MINOR is never downgraded; an older MAJOR or a garbage value is refused', async () => {
  const cases = [['2.5', /not downgrad/], ['1.0', /migrate/], ['banana', /invalid/]];
  for (const [value, pattern] of cases) {
    const { dir, cleanup } = await fresh();
    try {
      writeTree(dir, { 'proma/STATE.md': read(dir, 'proma/STATE.md').replace('protocol: 2.0', `protocol: ${value}`) });
      const before = snapshot(dir);
      const r = await call(upgrade, [], dir);
      assert.equal(r.code, 1, value);
      assert.match(r.err, pattern);
      assert.deepEqual(snapshot(dir), before);
    } finally { cleanup(); }
  }
});

test('an older MINOR in STATE is bumped to the tool version, other bytes untouched', async () => {
  const { dir, cleanup } = await fresh();
  try {
    const before = read(dir, 'proma/STATE.md');
    const tool = { version: '2.3', major: 2, minor: 3 };
    const plan = planUpgrade(dir, { env: {} }, tool);
    const state = plan.files.find((f) => f.path === 'proma/STATE.md');
    assert.equal(state.content, before.replace('protocol: 2.0', 'protocol: 2.3'));
  } finally { cleanup(); }
});

test('upgrade accepts --help and rejects unknown flags', async () => {
  const { dir, cleanup } = tempDir();
  try {
    let out = '';
    assert.equal(await main(['upgrade', '--help'], { cwd: dir, env: {}, stdout: (s) => { out += s; }, stderr: () => {} }), 0);
    assert.match(out, /^Usage: proma upgrade/);
    assert.equal((await call(upgrade, ['--wat'], dir)).code, 2);
  } finally { cleanup(); }
});
