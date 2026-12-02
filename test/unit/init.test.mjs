// `proma init`: scaffolding, injection, idempotency and safety.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdirSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, basename } from 'node:path';
import init from '../../cli/commands/init.mjs';
import { loadProject } from '../../cli/lib/project.mjs';
import { renderViews } from '../../cli/lib/render.mjs';
import { shippedBlock } from '../../cli/lib/inject.mjs';
import { checkProject } from '../../cli/lib/check/index.mjs';
import { tempDir, writeTree, fixture, PROTOCOL_PATH } from './_helpers.mjs';

const TODAY = '2026-12-02';
const BLOCK = shippedBlock();

async function run(args, dir, env = {}) {
  let out = '';
  let err = '';
  const code = await init.run(args, { cwd: dir, env: { PROMA_TODAY: TODAY, ...env }, stdout: (s) => { out += s; }, stderr: (s) => { err += s; } });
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
/** The only backup directory under proma/.backup/ (root-relative POSIX path). */
const backupDir = (dir) => {
  const names = readdirSync(join(dir, 'proma', '.backup'));
  assert.equal(names.length, 1, `one backup dir, got ${names}`);
  return `proma/.backup/${names[0]}`;
};

test('module contract', () => {
  assert.equal(init.name, 'init');
  assert.equal(typeof init.summary, 'string');
  assert.equal(typeof init.usage, 'string');
  assert.equal(typeof init.run, 'function');
});

test('empty repo: scaffolds proma/, AGENTS.md and .gitattributes and lists every file', async () => {
  const { dir, cleanup } = tempDir();
  try {
    const r = await run([], dir);
    assert.equal(r.code, 0, r.err);
    const files = Object.keys(snapshot(dir)).sort();
    assert.deepEqual(files, [
      '.gitattributes', '.gitignore', 'AGENTS.md', 'proma/.install.json', 'proma/BACKLOG.md', 'proma/EXTENSIONS.md', 'proma/INBOX.md', 'proma/LOG.md',
      'proma/PROGRESS.md', 'proma/PROTOCOL.md', 'proma/ROADMAP.md', 'proma/STATE.md', 'proma/TODO.md',
    ].sort());
    assert.equal(read(dir, 'proma/PROTOCOL.md'), readFileSync(PROTOCOL_PATH, 'utf8').replace(/\r\n/g, '\n'));
    assert.equal(read(dir, 'AGENTS.md'), `${BLOCK}\n`);
    assert.equal(read(dir, '.gitattributes'), 'proma/LOG.md merge=union\n');
    const state = read(dir, 'proma/STATE.md');
    assert.match(state, new RegExp(`project: ${basename(dir)}\\n`));
    assert.match(state, /last_tick: 2026-12-02/);
    assert.match(state, /last_agent: unknown/);
    for (const f of files) assert.ok(r.out.includes(f), `output lists ${f}`);
    assert.ok(!r.out.includes('{{'));
  } finally { cleanup(); }
});

test('name, description and agent come from arguments, then PROMA_AGENT', async () => {
  const { dir, cleanup } = tempDir();
  try {
    const r = await run(['Lighthouse', 'Coastal', 'weather', 'stations', '--agent', 'claude-code/opus-5.5'], dir);
    assert.equal(r.code, 0, r.err);
    assert.match(read(dir, 'proma/STATE.md'), /project: Lighthouse\n/);
    assert.match(read(dir, 'proma/STATE.md'), /last_agent: claude-code\/opus-5\.5\n/);
    assert.match(read(dir, 'proma/ROADMAP.md'), /Terminal goal: Coastal weather stations/);
    assert.match(read(dir, 'proma/LOG.md'), /\[claude-code\/opus-5\.5\] - init — ProMa initialized: Coastal weather stations/);
  } finally { cleanup(); }
  const second = tempDir();
  try {
    const r = await run(['X'], second.dir, { PROMA_AGENT: 'codex/gpt-5.5' });
    assert.equal(r.code, 0, r.err);
    assert.match(read(second.dir, 'proma/STATE.md'), /last_agent: codex\/gpt-5\.5\n/);
  } finally { second.cleanup(); }
});

test('an invalid agent id or unknown flag is a usage error (exit 2) and writes nothing', async () => {
  const { dir, cleanup } = tempDir();
  try {
    for (const args of [['--agent', '../x'], ['--agent', 'Bad Agent'], ['--nope']]) {
      const r = await run(args, dir);
      assert.equal(r.code, 2, args.join(' '));
      assert.match(r.err, /proma init/);
    }
    assert.deepEqual(snapshot(dir), {});
  } finally { cleanup(); }
});

test('a fresh init renders to exactly its committed views', async () => {
  const { dir, cleanup } = tempDir();
  try {
    assert.equal((await run(['My | App', 'costs $& `x` {{DATE}}', '--agent', 'a/b'], dir)).code, 0);
    const model = loadProject(dir);
    const views = renderViews(model);
    assert.equal(views.todo, model.views.todo.text);
    assert.equal(views.progress, model.views.progress.text);
    assert.match(read(dir, 'proma/LOG.md'), /costs \$& `x` \{\{DATE\}\}/);
  } finally { cleanup(); }
});

test('a fresh init passes `proma check` with no findings', async () => {
  const { dir, cleanup } = tempDir();
  try {
    assert.equal((await run(['Demo', 'demo project', '--agent', 'claude/opus-5.5'], dir)).code, 0);
    const result = checkProject(loadProject(dir), { strict: true });
    assert.deepEqual(result.findings, []);
    assert.equal(result.ok, true);
  } finally { cleanup(); }
});

test('refuses when proma/STATE.md exists, and --force re-scaffolds with copies in proma/.backup/', async () => {
  const { dir, cleanup } = tempDir();
  try {
    await run(['A'], dir);
    const before = snapshot(dir);
    const r = await run(['B'], dir);
    assert.equal(r.code, 1);
    assert.match(r.err, /proma upgrade/);
    assert.match(r.err, /proma migrate/);
    assert.deepEqual(snapshot(dir), before);
    const forced = await run(['B', '--force'], dir);
    assert.equal(forced.code, 0, forced.err);
    assert.match(read(dir, 'proma/STATE.md'), /project: B\n/);
    assert.match(read(dir, `${backupDir(dir)}/proma/STATE.md`), /project: A\n/);
    assert.equal(existsSync(join(dir, 'proma', 'STATE.md.bak')), false);
  } finally { cleanup(); }
});

test('idempotent: init --force twice leaves every instruction file unchanged', async () => {
  const { dir, cleanup } = tempDir();
  try {
    mkdirSync(join(dir, '.claude'));
    writeTree(dir, { 'CLAUDE.md': '# Mine\n\nprose\n', 'AGENTS.md': '# Repo\n\nrules\n', '.gitattributes': '* text=auto\n' });
    await run(['A', '--gemini'], dir);
    const once = snapshot(dir);
    const r = await run(['A', '--gemini', '--force'], dir);
    assert.equal(r.code, 0, r.err);
    const twice = snapshot(dir);
    for (const f of ['AGENTS.md', 'CLAUDE.md', '.gitattributes', '.gemini/settings.json', 'proma/.install.json', 'proma/STATE.md']) {
      assert.equal(twice[f], once[f], f);
    }
    assert.equal(twice['AGENTS.md'].match(/PROMA:START/g).length, 1);
    assert.equal(twice['CLAUDE.md'].match(/@AGENTS\.md/g).length, 1);
    assert.equal(twice['.gitattributes'].match(/merge=union/g).length, 1);
  } finally { cleanup(); }
});

test('CLAUDE.md is created only for .claude/, --claude or CLAUDECODE', async () => {
  for (const [setup, args, env, expected] of [
    [() => {}, [], {}, false],
    [(d) => mkdirSync(join(d, '.claude')), [], {}, true],
    [() => {}, ['--claude'], {}, true],
    [() => {}, [], { CLAUDECODE: '1' }, true],
  ]) {
    const { dir, cleanup } = tempDir();
    try {
      setup(dir);
      assert.equal((await run(args, dir, env)).code, 0);
      assert.equal(existsSync(join(dir, 'CLAUDE.md')), expected);
      if (expected) assert.equal(read(dir, 'CLAUDE.md'), '@AGENTS.md\n');
    } finally { cleanup(); }
  }
});

test('CLAUDE.md with prose and a v1 block: block becomes @AGENTS.md, prose kept', async () => {
  const { dir, cleanup } = tempDir();
  try {
    const v1 = readFileSync(fixture('v1-clean', 'CLAUDE.md'), 'utf8');
    writeTree(dir, { 'CLAUDE.md': v1 });
    const r = await run(['--force'], dir);
    assert.equal(r.code, 0, r.err);
    const out = read(dir, 'CLAUDE.md');
    assert.equal(out.match(/@AGENTS\.md/g).length, 1);
    assert.ok(out.includes('## Build and test') && out.includes('## Notes for humans'));
    assert.ok(!out.includes('PROMA:'));
    assert.equal(read(dir, `${backupDir(dir)}/CLAUDE.md`), v1);
  } finally { cleanup(); }
});

test('existing AGENTS.md: block inserted after the H1 and the original saved under proma/.backup/', async () => {
  const { dir, cleanup } = tempDir();
  try {
    writeTree(dir, { 'AGENTS.md': '# Repo\n\nBuild with make.\n' });
    const r = await run([], dir);
    assert.equal(r.code, 0, r.err);
    assert.equal(read(dir, 'AGENTS.md'), `# Repo\n\n${BLOCK}\n\nBuild with make.\n`);
    assert.equal(read(dir, `${backupDir(dir)}/AGENTS.md`), '# Repo\n\nBuild with make.\n');
    assert.match(r.out, /proma\/\.backup\/\d{8}-\d{6}/);
    assert.equal(existsSync(join(dir, 'AGENTS.md.bak')), false);
  } finally { cleanup(); }
});

test('a 30 KB AGENTS.md: block goes on top; a late existing block warns about the 20 KiB budget', async () => {
  const big = 'user content line\n'.repeat(1800);
  const a = tempDir();
  try {
    writeTree(a.dir, { 'AGENTS.md': big });
    const r = await run([], a.dir);
    assert.equal(r.code, 0, r.err);
    assert.ok(read(a.dir, 'AGENTS.md').startsWith(BLOCK));
    assert.equal(r.err, '');
  } finally { a.cleanup(); }
  const b = tempDir();
  try {
    writeTree(b.dir, { 'AGENTS.md': `${big}\n${BLOCK}\n` });
    const r = await run([], b.dir);
    assert.equal(r.code, 0, r.err);
    assert.match(r.err, /20 KiB/);
    assert.equal(read(b.dir, 'AGENTS.md'), `${big}\n${BLOCK}\n`);
  } finally { b.cleanup(); }
});

test('a hand-edited v2 block is not overwritten: AGENTS.md.proma-new is written and reported', async () => {
  const { dir, cleanup } = tempDir();
  try {
    const edited = `# Repo\n\n${BLOCK.replace('Every session', 'Each session')}\n`;
    writeTree(dir, { 'AGENTS.md': edited });
    const r = await run([], dir);
    assert.equal(r.code, 0, r.err);
    assert.equal(read(dir, 'AGENTS.md'), edited);
    assert.equal(read(dir, 'AGENTS.md.proma-new'), `# Repo\n\n${BLOCK}\n`);
    assert.match(r.out, /AGENTS\.md\.proma-new/);
    assert.equal(existsSync(join(dir, 'AGENTS.md.bak')), false);
  } finally { cleanup(); }
});

test('CRLF and BOM are preserved in AGENTS.md, CLAUDE.md and .gitattributes', async () => {
  const { dir, cleanup } = tempDir();
  try {
    writeTree(dir, {
      'AGENTS.md': '﻿# Repo\r\n\r\nrules\r\n',
      'CLAUDE.md': '﻿prose\r\n',
      '.gitattributes': '* text=auto\r\n',
    });
    const r = await run([], dir);
    assert.equal(r.code, 0, r.err);
    assert.equal(read(dir, 'AGENTS.md'), `﻿# Repo\r\n\r\n${BLOCK.replace(/\n/g, '\r\n')}\r\n\r\nrules\r\n`);
    assert.equal(read(dir, 'CLAUDE.md'), '﻿prose\r\n@AGENTS.md\r\n');
    assert.equal(read(dir, '.gitattributes'), '* text=auto\r\nproma/LOG.md merge=union\r\n');
  } finally { cleanup(); }
});

test('Gemini settings: untouched without .gemini/ or --gemini', async () => {
  const { dir, cleanup } = tempDir();
  try {
    await run([], dir);
    assert.equal(existsSync(join(dir, '.gemini')), false);
  } finally { cleanup(); }
});

test('Gemini settings: --gemini creates them, an existing .gemini/ merges them', async () => {
  const a = tempDir();
  try {
    await run(['--gemini'], a.dir);
    assert.deepEqual(JSON.parse(read(a.dir, '.gemini/settings.json')).context.fileName, ['AGENTS.md', 'GEMINI.md']);
  } finally { a.cleanup(); }
  const b = tempDir();
  try {
    writeTree(b.dir, { '.gemini/settings.json': '{"context":{"fileName":"GEMINI.md"},"theme":"dark"}\n' });
    const r = await run([], b.dir);
    assert.equal(r.code, 0, r.err);
    const settings = JSON.parse(read(b.dir, '.gemini/settings.json'));
    assert.deepEqual(settings.context.fileName, ['GEMINI.md', 'AGENTS.md']);
    assert.equal(settings.theme, 'dark');
    assert.ok(existsSync(join(b.dir, ...backupDir(b.dir).split('/'), '.gemini', 'settings.json')));
  } finally { b.cleanup(); }
});

test('Gemini settings with JSONC are not written; manual instructions are printed', async () => {
  const { dir, cleanup } = tempDir();
  try {
    const jsonc = '{\n  // my theme\n  "theme": "dark",\n}\n';
    writeTree(dir, { '.gemini/settings.json': jsonc });
    const r = await run([], dir);
    assert.equal(r.code, 0, r.err);
    assert.equal(read(dir, '.gemini/settings.json'), jsonc);
    assert.match(r.err, /"fileName": \["AGENTS\.md", "GEMINI\.md"\]/);
  } finally { cleanup(); }
});

test('--gemini-md creates GEMINI.md with the import and warns about Antigravity', async () => {
  const { dir, cleanup } = tempDir();
  try {
    const r = await run(['--gemini-md'], dir);
    assert.equal(r.code, 0, r.err);
    assert.equal(read(dir, 'GEMINI.md'), '@AGENTS.md\n');
    assert.match(r.err, /Antigravity/);
  } finally { cleanup(); }
});

test('--pre-commit installs a hook only when none exists, otherwise prints the snippet', async () => {
  const a = tempDir();
  try {
    mkdirSync(join(a.dir, '.git'));
    const r = await run(['--pre-commit'], a.dir);
    assert.equal(r.code, 0, r.err);
    assert.match(read(a.dir, '.git/hooks/pre-commit'), /npx -y proma-cli check/);
    assert.match(r.out, /\.git\/hooks\/pre-commit/);
  } finally { a.cleanup(); }
  const b = tempDir();
  try {
    writeTree(b.dir, { '.git/hooks/pre-commit': '#!/bin/sh\necho mine\n' });
    const r = await run(['--pre-commit'], b.dir);
    assert.equal(read(b.dir, '.git/hooks/pre-commit'), '#!/bin/sh\necho mine\n');
    assert.match(r.out, /npx -y proma-cli check/);
  } finally { b.cleanup(); }
  const c = tempDir();
  try {
    const r = await run(['--pre-commit'], c.dir);
    assert.equal(existsSync(join(c.dir, '.git')), false);
    assert.match(r.out, /npx -y proma-cli check/);
  } finally { c.cleanup(); }
});

test('no hook is installed without --pre-commit', async () => {
  const { dir, cleanup } = tempDir();
  try {
    mkdirSync(join(dir, '.git'));
    await run([], dir);
    assert.equal(existsSync(join(dir, '.git', 'hooks', 'pre-commit')), false);
  } finally { cleanup(); }
});

test('path traversal is impossible: hostile names never write outside the project root', async () => {
  const { dir: parent, cleanup } = tempDir();
  try {
    const repo = join(parent, 'repo');
    mkdirSync(repo);
    writeFileSync(join(parent, 'keep.txt'), 'x');
    const r = await run(['../../escape', '../../../etc/passwd', '--agent', 'a/b'], repo);
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(readdirSync(parent).sort(), ['keep.txt', 'repo']);
    for (const line of r.out.split('\n').filter((l) => /^\s+(created|modified)/.test(l))) assert.ok(!line.includes('..'), line);
    assert.match(read(repo, 'proma/STATE.md'), /project: \.\.\/\.\.\/escape\n/);
  } finally { cleanup(); }
});
