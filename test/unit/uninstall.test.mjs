// `proma uninstall`: removes what init added, keeps state, round-trips instruction files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync, statSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import init from '../../cli/commands/init.mjs';
import uninstall from '../../cli/commands/uninstall.mjs';
import { main } from '../../cli/proma.mjs';
import { shippedBlock } from '../../cli/lib/inject.mjs';
import { tempDir, writeTree, fixture } from './_helpers.mjs';

const BLOCK = shippedBlock();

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
const backupDir = (dir) => {
  const names = readdirSync(join(dir, 'proma', '.backup'));
  assert.equal(names.length, 1, `one backup dir, got ${names}`);
  return `proma/.backup/${names[0]}`;
};
const without = (snap, pred) => Object.fromEntries(Object.entries(snap).filter(([k]) => !pred(k)));

test('module contract', () => {
  assert.equal(uninstall.name, 'uninstall');
  assert.equal(typeof uninstall.summary, 'string');
  assert.equal(typeof uninstall.usage, 'string');
});

test('empty repo round trip: init then uninstall removes every added file but keeps state', async () => {
  const { dir, cleanup } = tempDir();
  try {
    mkdirSync(join(dir, '.git'));
    await call(init, ['App', '--claude', '--gemini', '--gemini-md', '--pre-commit'], dir);
    const r = await call(uninstall, [], dir);
    assert.equal(r.code, 0, r.err);
    const left = Object.keys(snapshot(dir)).sort();
    assert.deepEqual(left, [
      '.gitattributes', '.gitignore', 'proma/.install.json', 'proma/BACKLOG.md', 'proma/EXTENSIONS.md', 'proma/INBOX.md', 'proma/LOG.md', 'proma/PROGRESS.md',
      'proma/ROADMAP.md', 'proma/STATE.md', 'proma/TODO.md',
    ]);
    assert.equal(existsSync(join(dir, '.gemini')), false, 'empty .gemini/ removed');
    assert.match(r.out, /removed\s+AGENTS\.md/);
  } finally { cleanup(); }
});

test('round trip restores existing instruction files byte for byte (LF)', async () => {
  const { dir, cleanup } = tempDir();
  try {
    const original = {
      'AGENTS.md': '# Repo\n\nBuild with make.\n',
      'CLAUDE.md': '# Claude notes\n\nprose\n',
      'GEMINI.md': 'gemini prose\n',
      '.gitattributes': '* text=auto\n*.png binary\n',
      '.gemini/settings.json': '{\n  "theme": "dark",\n  "context": {\n    "fileName": "GEMINI.md"\n  }\n}\n',
    };
    writeTree(dir, original);
    await call(init, ['App', '--gemini-md'], dir);
    assert.notEqual(read(dir, 'AGENTS.md'), original['AGENTS.md']);
    const r = await call(uninstall, [], dir);
    assert.equal(r.code, 0, r.err);
    for (const [path, content] of Object.entries(original)) {
      if (path === '.gitattributes') assert.equal(read(dir, path), `${content}proma/LOG.md merge=union\n`, 'the merge line stays while LOG.md stays');
      else if (path === '.gemini/settings.json') assert.deepEqual(JSON.parse(read(dir, path)), JSON.parse(content), path);
      else assert.equal(read(dir, path), content, path);
    }
  } finally { cleanup(); }
});

test('round trip restores CRLF and BOM files byte for byte', async () => {
  const { dir, cleanup } = tempDir();
  try {
    const original = {
      'AGENTS.md': '﻿# Repo\r\n\r\nrules\r\n',
      'CLAUDE.md': '﻿prose\r\n',
      '.gitattributes': '* text=auto\r\n',
    };
    writeTree(dir, original);
    await call(init, ['App'], dir);
    await call(uninstall, [], dir);
    for (const [path, content] of Object.entries(original)) {
      const kept = path === '.gitattributes' ? `${content}proma/LOG.md merge=union\r\n` : content;
      assert.equal(read(dir, path), kept, path);
    }
  } finally { cleanup(); }
});

test('round trip with no trailing newline in CLAUDE.md or .gitattributes', async () => {
  const { dir, cleanup } = tempDir();
  try {
    writeTree(dir, { 'CLAUDE.md': 'prose', '.gitattributes': '* text=auto' });
    await call(init, ['App'], dir);
    await call(uninstall, [], dir);
    assert.equal(read(dir, 'CLAUDE.md'), 'prose');
    assert.equal(read(dir, '.gitattributes'), '* text=auto\nproma/LOG.md merge=union');
  } finally { cleanup(); }
});

test('uninstall keeps every state file untouched and removes PROTOCOL.md; the install record keeps only what stays', async () => {
  const { dir, cleanup } = tempDir();
  try {
    await call(init, ['App', '--gemini'], dir);
    writeTree(dir, { 'proma/decisions/ADR-001-x.md': '### ADR-001 — x\n', 'proma/archive/2026-11.md': '# a\n' });
    const before = snapshot(dir);
    const r = await call(uninstall, [], dir);
    assert.equal(r.code, 0, r.err);
    const after = snapshot(dir);
    const keep = (k) => k.startsWith('proma/') && k !== 'proma/PROTOCOL.md';
    assert.deepEqual(Object.keys(after).filter((k) => k.startsWith('proma/')).sort(), Object.keys(before).filter(keep).sort());
    for (const k of Object.keys(after).filter((x) => x.startsWith('proma/') && x !== 'proma/.install.json')) assert.equal(after[k], before[k]);
    assert.deepEqual(JSON.parse(after['proma/.install.json']), { gitattributes: true, gitignore: true });
    assert.match(r.out, /removed\s+proma\/PROTOCOL\.md/);
  } finally { cleanup(); }
});

test('uninstall twice is a no-op', async () => {
  const { dir, cleanup } = tempDir();
  try {
    await call(init, ['App', '--claude'], dir);
    await call(uninstall, [], dir);
    const once = snapshot(dir);
    const r = await call(uninstall, [], dir);
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /nothing to change/);
    assert.deepEqual(snapshot(dir), once);
  } finally { cleanup(); }
});

test('uninstall in a directory with no ProMa leaves foreign files alone', async () => {
  const { dir, cleanup } = tempDir();
  try {
    writeTree(dir, { 'AGENTS.md': 'mine\n', 'CLAUDE.md': 'mine\n', '.gitattributes': 'x\n' });
    const before = snapshot(dir);
    const r = await call(uninstall, [], dir);
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(snapshot(dir), before);
  } finally { cleanup(); }
});

test('a hand-edited block is removed but its text is kept under proma/.backup/', async () => {
  const { dir, cleanup } = tempDir();
  try {
    const edited = `# Repo\n\n${BLOCK.replace('Every session', 'Each session')}\n\nrules\n`;
    writeTree(dir, { 'AGENTS.md': edited });
    await call(uninstall, [], dir);
    assert.equal(read(dir, 'AGENTS.md'), '# Repo\n\nrules\n');
    assert.equal(read(dir, `${backupDir(dir)}/AGENTS.md`), edited);
    assert.equal(existsSync(join(dir, 'AGENTS.md.bak')), false);
  } finally { cleanup(); }
});

test('only lines recorded as added are removed: the merge line goes with --purge, the import line at once', async () => {
  const { dir, cleanup } = tempDir();
  try {
    writeTree(dir, {
      '.gitattributes': 'a\nproma/LOG.md merge=union\nb\n', 'CLAUDE.md': 'x\n@AGENTS.md\ny\n',
      'proma/.install.json': JSON.stringify({ imports: ['CLAUDE.md'], gitattributes: true }),
    });
    await call(uninstall, [], dir);
    assert.equal(read(dir, '.gitattributes'), 'a\nproma/LOG.md merge=union\nb\n');
    assert.equal(read(dir, 'CLAUDE.md'), 'x\ny\n');
    await call(uninstall, ['--purge', '--yes'], dir);
    assert.equal(read(dir, '.gitattributes'), 'a\nb\n');
  } finally { cleanup(); }
});

test('Gemini settings: without a record both entries are stripped; JSONC is left alone with a warning', async () => {
  const a = tempDir();
  try {
    writeTree(a.dir, { '.gemini/settings.json': '{"theme":"dark","context":{"fileName":["AGENTS.md","GEMINI.md"]}}\n' });
    await call(uninstall, [], a.dir);
    assert.deepEqual(JSON.parse(read(a.dir, '.gemini/settings.json')), { theme: 'dark' });
  } finally { a.cleanup(); }
  const b = tempDir();
  try {
    const jsonc = '{ // c\n "context": {"fileName": ["AGENTS.md"]},\n}\n';
    writeTree(b.dir, { '.gemini/settings.json': jsonc });
    const r = await call(uninstall, [], b.dir);
    assert.equal(r.code, 0, r.err);
    assert.equal(read(b.dir, '.gemini/settings.json'), jsonc);
    assert.match(r.err, /by hand/);
  } finally { b.cleanup(); }
});

test('Gemini settings without ProMa entries are untouched', async () => {
  const { dir, cleanup } = tempDir();
  try {
    writeTree(dir, { '.gemini/settings.json': '{"theme":"dark"}\n' });
    await call(uninstall, [], dir);
    assert.equal(read(dir, '.gemini/settings.json'), '{"theme":"dark"}\n');
  } finally { cleanup(); }
});

test('a foreign pre-commit hook is never removed, ours is', async () => {
  const a = tempDir();
  try {
    writeTree(a.dir, { '.git/hooks/pre-commit': '#!/bin/sh\necho mine\n' });
    await call(init, ['--pre-commit'], a.dir);
    await call(uninstall, [], a.dir);
    assert.equal(read(a.dir, '.git/hooks/pre-commit'), '#!/bin/sh\necho mine\n');
  } finally { a.cleanup(); }
});

test('--purge without --yes lists what would be deleted, exits 1 and changes nothing', async () => {
  const { dir, cleanup } = tempDir();
  try {
    await call(init, ['App'], dir);
    const before = snapshot(dir);
    const r = await call(uninstall, ['--purge'], dir);
    assert.equal(r.code, 1);
    assert.match(r.err, /proma\/STATE\.md/);
    assert.match(r.err, /--yes/);
    assert.deepEqual(snapshot(dir), before);
  } finally { cleanup(); }
});

test('--purge --yes deletes proma/ entirely and restores the instruction files', async () => {
  const { dir, cleanup } = tempDir();
  try {
    writeTree(dir, { 'AGENTS.md': '# Repo\n\nrules\n', 'keep.txt': 'x' });
    await call(init, ['App'], dir);
    writeTree(dir, { 'proma/decisions/ADR-001-x.md': '### ADR-001 — x\n' });
    const r = await call(uninstall, ['--purge', '--yes'], dir);
    assert.equal(r.code, 0, r.err);
    assert.equal(existsSync(join(dir, 'proma')), false);
    assert.equal(read(dir, 'AGENTS.md'), '# Repo\n\nrules\n');
    assert.equal(read(dir, 'keep.txt'), 'x');
    assert.deepEqual(without(snapshot(dir), (k) => k.endsWith('.bak')), { 'AGENTS.md': '# Repo\n\nrules\n', 'keep.txt': 'x' });
  } finally { cleanup(); }
});

test('purge on a v1 project never touches files outside proma/ except the instruction files', async () => {
  const { dir, cleanup } = tempDir();
  try {
    writeTree(dir, { 'src/main.c': 'int main(){}\n', 'proma/STATE.md': '# v1\n', 'proma/archive/a.md': 'a\n' });
    const r = await call(uninstall, ['--purge', '--yes'], dir);
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(Object.keys(snapshot(dir)), ['src/main.c']);
  } finally { cleanup(); }
});

test('uninstall rejects unknown flags and accepts --help', async () => {
  const { dir, cleanup } = tempDir();
  try {
    assert.equal((await call(uninstall, ['--nope'], dir)).code, 2);
    let out = '';
    assert.equal(await main(['uninstall', '--help'], { cwd: dir, env: {}, stdout: (s) => { out += s; }, stderr: () => {} }), 0);
    assert.match(out, /^Usage: proma uninstall/);
  } finally { cleanup(); }
});

test('uses the v1 fixture CLAUDE.md block conversion without losing prose on the way out', async () => {
  const { dir, cleanup } = tempDir();
  try {
    writeTree(dir, { 'CLAUDE.md': readFileSync(fixture('v1-clean', 'CLAUDE.md'), 'utf8') });
    await call(init, ['App', '--force'], dir);
    await call(uninstall, [], dir);
    const out = read(dir, 'CLAUDE.md');
    assert.ok(out.includes('## Style') && out.includes('## Notes for humans'));
    assert.ok(!out.includes('@AGENTS.md') && !out.includes('PROMA:'));
  } finally { cleanup(); }
});
