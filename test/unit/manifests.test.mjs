import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { REPO, tempDir } from './_helpers.mjs';

const CHECK = join(REPO, 'scripts', 'check-manifests.mjs');
const VALIDATE = join(REPO, 'scripts', 'validate-agy.mjs');
const FILES = [
  '.claude-plugin/plugin.json',
  '.claude-plugin/marketplace.json',
  '.codex-plugin/plugin.json',
  '.antigravity-plugin/plugin.json',
  'gemini-extension.json',
  'package.json',
  'hooks/hooks.json',
  'hooks.json',
];
const CLAUDE_CMD = 'node "${CLAUDE_PLUGIN_ROOT}${extensionPath}/cli/proma.mjs" hook session-start';
const AGY_CMD = 'node ./cli/proma.mjs hook session-start --format agy';

const readJson = (root, rel) => JSON.parse(readFileSync(join(root, rel), 'utf8'));
const writeJson = (root, rel, value) => writeFileSync(join(root, rel), `${JSON.stringify(value, null, 2)}\n`);
const runCheck = (root) => spawnSync(process.execPath, [CHECK, '--root', root], { encoding: 'utf8' });

/** A temp repo holding copies of just the manifest files. */
function manifestCopy() {
  const { dir, cleanup } = tempDir();
  for (const rel of FILES) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    cpSync(join(REPO, rel), join(dir, rel));
  }
  return { dir, cleanup };
}

/** Mutate one JSON manifest in a fresh copy, run the check and return { code, out }. */
function failing(rel, mutate) {
  const { dir, cleanup } = manifestCopy();
  try {
    writeJson(dir, rel, mutate(readJson(dir, rel)));
    const r = runCheck(dir);
    return { code: r.status, out: `${r.stdout}${r.stderr}` };
  } finally {
    cleanup();
  }
}

test('the repo manifests pass the check', () => {
  const r = runCheck(REPO);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /2\.0\.0-alpha\.0/);
});

test('every versioned manifest carries the same version as package.json', () => {
  const version = readJson(REPO, 'package.json').version;
  for (const rel of ['.claude-plugin/plugin.json', '.codex-plugin/plugin.json', '.antigravity-plugin/plugin.json', 'gemini-extension.json']) {
    assert.equal(readJson(REPO, rel).version, version, rel);
  }
});

test('there is no root plugin.json and no v1 hook script', () => {
  assert.equal(existsSync(join(REPO, 'plugin.json')), false);
  assert.equal(existsSync(join(REPO, 'hooks', 'tick-check.js')), false);
  assert.equal(existsSync(join(REPO, 'hooks', 'tick-check.test.mjs')), false);
});

test('hook files carry exactly the decided commands', () => {
  const claude = readJson(REPO, 'hooks/hooks.json').hooks.SessionStart;
  assert.equal(claude.length, 1);
  assert.equal('matcher' in claude[0], false);
  assert.deepEqual(claude[0].hooks, [{ type: 'command', command: CLAUDE_CMD, timeout: 10 }]);
  const agy = readJson(REPO, 'hooks.json');
  assert.deepEqual(Object.keys(agy), ['proma']);
  assert.equal(agy.proma.SessionStart[0].command, AGY_CMD);
});

test('manifest values the harnesses rely on', () => {
  assert.equal(readJson(REPO, 'gemini-extension.json').contextFileName, 'context/PROMA.md');
  const pkg = readJson(REPO, 'package.json');
  assert.deepEqual(pkg.pi, { skills: ['./skills'] });
  assert.ok(pkg.keywords.includes('pi-package'));
  assert.equal(pkg.name, 'proma-cli');
  const market = readJson(REPO, '.claude-plugin/marketplace.json');
  assert.equal(market.plugins[0].source, './');
  assert.equal(market.plugins[0].name, 'proma');
});

test('a version mismatch fails and names the file', () => {
  const r = failing('.codex-plugin/plugin.json', (m) => ({ ...m, version: '9.9.9' }));
  assert.equal(r.code, 1);
  assert.match(r.out, /\.codex-plugin\/plugin\.json/);
  assert.match(r.out, /9\.9\.9/);
});

test('a root plugin.json fails', () => {
  const { dir, cleanup } = manifestCopy();
  try {
    writeJson(dir, 'plugin.json', { name: 'proma' });
    const r = runCheck(dir);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /root plugin\.json/);
  } finally {
    cleanup();
  }
});

test('a wrong Claude hook command fails', () => {
  const r = failing('hooks/hooks.json', (m) => {
    const copy = structuredClone(m);
    copy.hooks.SessionStart[0].hooks[0].command = 'node "${CLAUDE_PLUGIN_ROOT}/cli/proma.mjs" hook session-start';
    return copy;
  });
  assert.equal(r.code, 1);
  assert.match(r.out, /hooks\/hooks\.json/);
});

test('a SessionStart matcher fails', () => {
  const r = failing('hooks/hooks.json', (m) => {
    const copy = structuredClone(m);
    copy.hooks.SessionStart[0].matcher = 'startup';
    return copy;
  });
  assert.equal(r.code, 1);
  assert.match(r.out, /matcher/);
});

test('a wrong agy hook command fails', () => {
  const r = failing('hooks.json', (m) => ({ proma: { ...m.proma, SessionStart: [{ ...m.proma.SessionStart[0], command: 'node ./cli/proma.mjs hook session-start' }] } }));
  assert.equal(r.code, 1);
  assert.match(r.out, /hooks\.json/);
});

test('a wrong plugin name fails', () => {
  const r = failing('gemini-extension.json', (m) => ({ ...m, name: 'proma-x' }));
  assert.equal(r.code, 1);
  assert.match(r.out, /gemini-extension\.json/);
});

test('a missing contextFileName fails', () => {
  const r = failing('gemini-extension.json', ({ contextFileName, ...rest }) => rest);
  assert.equal(r.code, 1);
  assert.match(r.out, /contextFileName/);
});

test('a marketplace entry that is not source "./" fails', () => {
  const r = failing('.claude-plugin/marketplace.json', (m) => ({ ...m, plugins: [{ ...m.plugins[0], source: './plugins/proma' }] }));
  assert.equal(r.code, 1);
  assert.match(r.out, /marketplace\.json/);
});

test('package.json without the pi skills entry fails', () => {
  const r = failing('package.json', ({ pi, ...rest }) => rest);
  assert.equal(r.code, 1);
  assert.match(r.out, /pi/);
});

test('malformed JSON fails and names the file', () => {
  const { dir, cleanup } = manifestCopy();
  try {
    writeFileSync(join(dir, '.antigravity-plugin', 'plugin.json'), '{ nope');
    const r = runCheck(dir);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /\.antigravity-plugin\/plugin\.json/);
  } finally {
    cleanup();
  }
});

test('a missing manifest fails', () => {
  const { dir, cleanup } = manifestCopy();
  try {
    rmSync(join(dir, '.codex-plugin', 'plugin.json'));
    const r = runCheck(dir);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /\.codex-plugin\/plugin\.json: missing/);
  } finally {
    cleanup();
  }
});

test('npm pack ships what the CLI needs at runtime and nothing else', { skip: process.env.PROMA_SKIP_PACK === '1' }, () => {
  const r = spawnSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: REPO, encoding: 'utf8', shell: process.platform === 'win32' });
  assert.equal(r.status, 0, r.stderr);
  const paths = JSON.parse(r.stdout)[0].files.map((f) => f.path);
  for (const needed of ['cli/proma.mjs', 'cli/lib/spec.mjs', 'spec/PROTOCOL.md', 'spec/agents-block.md', 'spec/templates/STATE.md', 'package.json', 'LICENSE', 'hooks/hooks.json', 'hooks.json', '.claude-plugin/plugin.json', '.codex-plugin/plugin.json', 'gemini-extension.json', 'context/PROMA.md', 'rules/AGENTS.md', 'skills/proma-boot/SKILL.md']) {
    assert.ok(paths.includes(needed), `${needed} missing from the tarball`);
  }
  const stray = paths.filter((p) => /^(test|docs|scripts|\.github)\//.test(p) || p.endsWith('.test.mjs'));
  assert.deepEqual(stray, []);
});

test('validate-agy skips cleanly when agy is not on PATH', () => {
  const { dir, cleanup } = tempDir();
  try {
    const r = spawnSync(process.execPath, [VALIDATE], { encoding: 'utf8', env: { PATH: dir, Path: dir, PATHEXT: process.env.PATHEXT ?? '' } });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /skip/i);
  } finally {
    cleanup();
  }
});
