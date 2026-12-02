// Finding 7: a file with mixed line endings is never silently normalized; --force-eol opts in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import init from '../../cli/commands/init.mjs';
import render from '../../cli/commands/render.mjs';
import tick from '../../cli/commands/tick.mjs';
import uninstall from '../../cli/commands/uninstall.mjs';
import upgrade from '../../cli/commands/upgrade.mjs';
import { writeAll } from '../../cli/lib/fsx.mjs';
import { fixture, tempCopy, tempDir, writeTree } from './_helpers.mjs';

const MIXED = 'one\r\ntwo\r\nthree\nfour\r\n';

async function call(cmd, args, dir, today = '2026-12-09') {
  let out = '';
  let err = '';
  const code = await cmd.run(args, {
    cwd: dir, env: { PROMA_TODAY: today }, stdout: (s) => { out += s; }, stderr: (s) => { err += s; },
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

const read = (dir, rel) => readFileSync(join(dir, ...rel.split('/')), 'utf8');

/** Rewrite a file so one of its CRLF line breaks becomes LF. */
const mixUp = (dir, rel) => {
  const crlf = read(dir, rel).replace(/\r?\n/g, '\r\n');
  writeFileSync(join(dir, ...rel.split('/')), crlf.replace('\r\n', '\n'));
};

test('writeAll refuses to rewrite an existing mixed-EOL file unless forceEol is set', () => {
  const t = tempDir();
  try {
    writeFileSync(join(t.dir, 'a.md'), MIXED);
    writeFileSync(join(t.dir, 'ok.md'), 'x\r\ny\r\n');
    assert.throws(
      () => writeAll(t.dir, [{ path: 'ok.md', content: 'new' }, { path: 'a.md', content: 'new' }]),
      (e) => e.code === 'E_MIXED_EOL' && /a\.md/.test(e.message) && /--force-eol/.test(e.message),
    );
    assert.equal(read(t.dir, 'a.md'), MIXED);
    assert.equal(read(t.dir, 'ok.md'), 'x\r\ny\r\n', 'nothing else was written either');
    writeAll(t.dir, [{ path: 'a.md', content: 'new' }], { forceEol: true });
    assert.equal(read(t.dir, 'a.md'), 'new');
  } finally { t.cleanup(); }
});

test('a pure CRLF or pure LF file, a new file and a delete are not affected', () => {
  const t = tempDir();
  try {
    writeFileSync(join(t.dir, 'crlf.md'), 'a\r\nb\r\n');
    writeFileSync(join(t.dir, 'mixed.md'), MIXED);
    writeAll(t.dir, [{ path: 'crlf.md', content: 'x' }, { path: 'new.md', content: 'y' }, { path: 'mixed.md', content: null }]);
    assert.equal(read(t.dir, 'crlf.md'), 'x');
  } finally { t.cleanup(); }
});

test('tick refuses a changed mixed-EOL file with a clear message and --force-eol allows it', async () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  try {
    mixUp(dir, 'proma/BACKLOG.md');
    const before = snapshot(dir);
    const r = await call(tick, [], dir);
    assert.equal(r.code, 1, r.out);
    assert.match(r.err, /proma\/BACKLOG\.md/);
    assert.match(r.err, /mixed line endings/);
    assert.match(r.err, /--force-eol/);
    assert.deepEqual(snapshot(dir), before);
    const forced = await call(tick, ['--force-eol'], dir);
    assert.equal(forced.code, 0, forced.err);
    assert.doesNotMatch(read(dir, 'proma/BACKLOG.md'), /[^\r]\n/, 'normalized to the dominant CRLF');
  } finally { cleanup(); }
});

test('render refuses a mixed-EOL view and --force-eol allows it', async () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  try {
    writeFileSync(join(dir, 'proma', 'TODO.md'), `${MIXED}stale\r\n`);
    const before = snapshot(dir);
    const r = await call(render, [], dir);
    assert.equal(r.code, 1, r.out);
    assert.match(r.err, /--force-eol/);
    assert.deepEqual(snapshot(dir), before);
    const forced = await call(render, ['--force-eol'], dir);
    assert.equal(forced.code, 0, forced.err);
  } finally { cleanup(); }
});

test('init --force, upgrade and uninstall honour the mixed-EOL rule too', async () => {
  const { dir, cleanup } = tempDir();
  try {
    writeTree(dir, { 'AGENTS.md': '# Repo\n\nrules\n' });
    await call(init, ['App'], dir, '2026-12-02');
    mixUp(dir, 'proma/STATE.md');
    const before = snapshot(dir);
    assert.equal((await call(init, ['App', '--force'], dir)).code, 1);
    assert.deepEqual(snapshot(dir), before);
    assert.equal((await call(init, ['App', '--force', '--force-eol'], dir)).code, 0);
    mixUp(dir, 'AGENTS.md');
    writeFileSync(join(dir, 'AGENTS.md'), `${read(dir, 'AGENTS.md').replace('<!-- PROMA:START v2 -->', '<!-- PROMA:START -->')}`);
    const up = await call(upgrade, [], dir);
    assert.equal(up.code, 1, up.out);
    assert.match(up.err, /--force-eol/);
    assert.equal((await call(upgrade, ['--force-eol'], dir)).code, 0);
    mixUp(dir, 'AGENTS.md');
    const un = await call(uninstall, [], dir);
    assert.equal(un.code, 1, un.out);
    assert.match(un.err, /--force-eol/);
    assert.equal((await call(uninstall, ['--force-eol'], dir)).code, 0);
  } finally { cleanup(); }
});
