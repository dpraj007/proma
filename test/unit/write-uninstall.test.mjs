// Finding 5: uninstall undoes only what init recorded as added.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import init from '../../cli/commands/init.mjs';
import uninstall from '../../cli/commands/uninstall.mjs';
import { appendLine, hasImportLine, removeLine } from '../../cli/lib/inject.mjs';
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
const record = (dir) => JSON.parse(read(dir, 'proma/.install.json'));

test('a pre-existing @AGENTS.md line is the user\'s: init does not claim it and uninstall keeps it', async () => {
  const { dir, cleanup } = tempDir();
  try {
    writeTree(dir, { 'CLAUDE.md': '# Mine\n@AGENTS.md\nprose\n' });
    await call(init, ['App', '--claude'], dir);
    assert.equal(read(dir, 'CLAUDE.md'), '# Mine\n@AGENTS.md\nprose\n');
    assert.equal(record(dir).imports, undefined);
    await call(uninstall, [], dir);
    assert.equal(read(dir, 'CLAUDE.md'), '# Mine\n@AGENTS.md\nprose\n');
  } finally { cleanup(); }
});

test('an @AGENTS.md line init appended is recorded and removed again; a file init created is deleted', async () => {
  const { dir, cleanup } = tempDir();
  try {
    writeTree(dir, { 'CLAUDE.md': 'prose\n' });
    await call(init, ['App', '--gemini-md'], dir);
    assert.deepEqual(record(dir).imports.sort(), ['CLAUDE.md', 'GEMINI.md']);
    assert.equal(read(dir, 'CLAUDE.md'), 'prose\n@AGENTS.md\n');
    await call(uninstall, [], dir);
    assert.equal(read(dir, 'CLAUDE.md'), 'prose\n');
    assert.equal(existsSync(join(dir, 'GEMINI.md')), false);
  } finally { cleanup(); }
});

test('the .gitattributes merge line stays while LOG.md is kept and goes only with --purge (section 16)', async () => {
  const { dir, cleanup } = tempDir();
  try {
    writeTree(dir, { '.gitattributes': '* text=auto\n' });
    await call(init, ['App'], dir);
    await call(uninstall, [], dir);
    assert.equal(read(dir, '.gitattributes'), '* text=auto\nproma/LOG.md merge=union\n');
    assert.ok(existsSync(join(dir, 'proma', 'LOG.md')));
    const purged = await call(uninstall, ['--purge', '--yes'], dir);
    assert.equal(purged.code, 0, purged.err);
    assert.equal(read(dir, '.gitattributes'), '* text=auto\n');
  } finally { cleanup(); }
});

test('a .gitattributes line that was already there is never removed, even with --purge', async () => {
  const { dir, cleanup } = tempDir();
  try {
    writeTree(dir, { '.gitattributes': 'proma/LOG.md merge=union\n' });
    await call(init, ['App'], dir);
    assert.equal(record(dir).gitattributes, undefined);
    await call(uninstall, ['--purge', '--yes'], dir);
    assert.equal(read(dir, '.gitattributes'), 'proma/LOG.md merge=union\n');
  } finally { cleanup(); }
});

test('removeLine and hasImportLine ignore @AGENTS.md inside code fences and comments', () => {
  const fenced = 'intro\n```md\n@AGENTS.md\n```\n~~~\n@AGENTS.md\n~~~\n<!--\n@AGENTS.md\n-->\n';
  assert.equal(removeLine(fenced, '@AGENTS.md'), fenced);
  assert.equal(hasImportLine(fenced), false);
  assert.equal(removeLine(`${fenced}@AGENTS.md\n`, '@AGENTS.md'), `${fenced}`);
  assert.equal(hasImportLine(`${fenced}@AGENTS.md\n`), true);
  assert.equal(removeLine(appendLine('a\n', 'x'), 'x'), 'a\n');
});

test('init adds a real import when the only @AGENTS.md is in a code fence, and uninstall keeps the fenced one', async () => {
  const { dir, cleanup } = tempDir();
  try {
    const doc = 'How to wire it:\n```\n@AGENTS.md\n```\n';
    writeTree(dir, { 'CLAUDE.md': doc });
    await call(init, ['App'], dir);
    assert.equal(read(dir, 'CLAUDE.md'), `${doc}@AGENTS.md\n`);
    await call(uninstall, [], dir);
    assert.equal(read(dir, 'CLAUDE.md'), doc);
  } finally { cleanup(); }
});
