// Every path a manifest or hook file points at exists in the repo, so each
// harness finds its skills, context and hook script after install.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { REPO } from './_helpers.mjs';

const readJson = (rel) => JSON.parse(readFileSync(join(REPO, rel), 'utf8'));
const isDir = (rel) => existsSync(join(REPO, rel)) && statSync(join(REPO, rel)).isDirectory();
const isFile = (rel) => existsSync(join(REPO, rel)) && statSync(join(REPO, rel)).isFile();
const strip = (rel) => rel.replace(/^\.\//, '').replace(/\/$/, '');
const SKILLS = ['adr', 'boot', 'epic', 'inbox', 'init', 'status', 'task', 'tick'].map((s) => `proma-${s}`);

/** Skill folders that hold a SKILL.md under `rel`. */
const skillDirs = (rel) => readdirSync(join(REPO, rel)).filter((n) => isFile(`${rel}/${n}/SKILL.md`)).sort();

test('the Gemini context file exists', () => {
  assert.ok(isFile(readJson('gemini-extension.json').contextFileName));
});

test('the Codex skills path holds the eight proma skills', () => {
  const rel = strip(readJson('.codex-plugin/plugin.json').skills);
  assert.ok(isDir(rel), rel);
  assert.deepEqual(skillDirs(rel), SKILLS);
});

test('every pi skills entry is a folder of the eight proma skills', () => {
  const entries = readJson('package.json').pi.skills;
  assert.ok(entries.length > 0);
  for (const e of entries) assert.deepEqual(skillDirs(strip(e)), SKILLS, e);
});

test('the Antigravity rule file is the context file, byte for byte', () => {
  assert.deepEqual(readFileSync(join(REPO, 'rules', 'AGENTS.md')), readFileSync(join(REPO, 'context', 'PROMA.md')));
});

test('both hook files run a script that exists', () => {
  const claude = readJson('hooks/hooks.json').hooks.SessionStart[0].hooks[0].command;
  const agy = readJson('hooks.json').proma.SessionStart[0].command;
  for (const cmd of [claude, agy]) {
    const script = cmd.match(/(cli\/proma\.mjs)/);
    assert.ok(script && isFile(script[1]), cmd);
  }
});

test('every package.json files entry exists', () => {
  for (const f of readJson('package.json').files) {
    assert.ok(f.endsWith('/') ? isDir(strip(f)) : isFile(f), f);
  }
});
