// Finding 2: backups live in proma/.backup/<stamp>/, are never clobbered and are git-ignored.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import init from '../../cli/commands/init.mjs';
import uninstall from '../../cli/commands/uninstall.mjs';
import { tempDir, writeTree } from './_helpers.mjs';

async function call(cmd, args, dir) {
  let out = '';
  let err = '';
  const code = await cmd.run(args, {
    cwd: dir, env: { PROMA_TODAY: '2026-12-02' }, stdout: (s) => { out += s; }, stderr: (s) => { err += s; },
  });
  return { code, out, err };
}
const read = (dir, rel) => readFileSync(join(dir, ...rel.split('/')), 'utf8');
const backups = (dir) => readdirSync(join(dir, 'proma', '.backup')).sort();
const allFiles = (dir) => readdirSync(dir, { recursive: true }).map((p) => String(p).replaceAll('\\', '/'));

test('init --force twice keeps the first backup: the human task is not lost', async () => {
  const { dir, cleanup } = tempDir();
  try {
    await call(init, ['App'], dir);
    const backlog = `${read(dir, 'proma/BACKLOG.md')}\n### TASK-777 — My precious task\n- status: open\n`;
    writeFileSync(join(dir, 'proma', 'BACKLOG.md'), backlog);
    const first = await call(init, ['App', '--force'], dir);
    assert.equal(first.code, 0, first.err);
    assert.match(first.out, /proma\/\.backup\/\d{8}-\d{6}/);
    writeFileSync(join(dir, 'proma', 'BACKLOG.md'), `${backlog}
### TASK-888 — Second human task
- status: open
`);
    const second = await call(init, ['App', '--force'], dir);
    assert.equal(second.code, 0, second.err);
    const dirs = backups(dir);
    assert.equal(dirs.length, 2, 'each run gets its own backup directory');
    const saved = dirs.map((d) => read(dir, `proma/.backup/${d}/proma/BACKLOG.md`));
    assert.ok(saved[0].includes('TASK-777') && !saved[0].includes('TASK-888'), 'first backup keeps TASK-777 as it was');
    assert.ok(saved[1].includes('TASK-888'), 'second backup has its own copy');
  } finally { cleanup(); }
});

test('no .bak file is ever written next to a user file', async () => {
  const { dir, cleanup } = tempDir();
  try {
    writeTree(dir, { 'AGENTS.md': '# Repo\n\nrules\n', 'CLAUDE.md': 'prose\n' });
    await call(init, ['App', '--claude'], dir);
    await call(init, ['App', '--claude', '--force'], dir);
    assert.deepEqual(allFiles(dir).filter((p) => p.endsWith('.bak')), []);
  } finally { cleanup(); }
});

test('init --force backs up every scaffold file it replaces, vendored protocol included', async () => {
  const { dir, cleanup } = tempDir();
  try {
    await call(init, ['App'], dir);
    writeFileSync(join(dir, 'proma', 'PROTOCOL.md'), '<!-- proma-protocol: 2.0 -->\nlocal edit\n');
    await call(init, ['App2', '--force'], dir);
    const [d] = backups(dir);
    for (const f of ['STATE', 'ROADMAP', 'BACKLOG', 'INBOX', 'LOG', 'EXTENSIONS', 'PROTOCOL']) {
      assert.ok(existsSync(join(dir, 'proma', '.backup', d, 'proma', `${f}.md`)), `${f}.md backed up`);
    }
    assert.match(read(dir, `proma/.backup/${d}/proma/PROTOCOL.md`), /local edit/);
  } finally { cleanup(); }
});

test('init adds proma/.backup/ to .gitignore once and records it for uninstall', async () => {
  const { dir, cleanup } = tempDir();
  try {
    writeTree(dir, { '.gitignore': 'node_modules\n' });
    await call(init, ['App'], dir);
    await call(init, ['App', '--force'], dir);
    assert.equal(read(dir, '.gitignore'), 'node_modules\nproma/.backup/\n');
    assert.equal(JSON.parse(read(dir, 'proma/.install.json')).gitignore, true);
  } finally { cleanup(); }
});

test('init leaves a .gitignore that already ignores the backups alone and does not claim the line', async () => {
  const { dir, cleanup } = tempDir();
  try {
    writeTree(dir, { '.gitignore': '/proma/.backup\n' });
    await call(init, ['App'], dir);
    assert.equal(read(dir, '.gitignore'), '/proma/.backup\n');
    assert.equal(existsSync(join(dir, 'proma', '.install.json')) && JSON.parse(read(dir, 'proma/.install.json')).gitignore, false);
  } finally { cleanup(); }
});

test('uninstall --purge removes the ignore line init added; a plain uninstall keeps it', async () => {
  const { dir, cleanup } = tempDir();
  try {
    writeTree(dir, { '.gitignore': 'dist\n' });
    await call(init, ['App'], dir);
    await call(uninstall, [], dir);
    assert.equal(read(dir, '.gitignore'), 'dist\nproma/.backup/\n');
    await call(uninstall, ['--purge', '--yes'], dir);
    assert.equal(read(dir, '.gitignore'), 'dist\n');
  } finally { cleanup(); }
});
