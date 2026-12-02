// Phase 5 contract for skills/ and context/PROMA.md (plan: "Skills and context rewrite").
// Skills are prose, so these tests pin the mechanical parts: layout, frontmatter, size, banned
// harness-specific strings, and that every CLI command and flag a skill names really exists.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { COMMANDS, loadCommand } from '../../cli/proma.mjs';
import { BUDGETS } from '../../cli/lib/spec.mjs';
import { REPO } from './_helpers.mjs';

const SKILLS_DIR = join(REPO, 'skills');
const SUFFIXES = ['init', 'boot', 'task', 'epic', 'inbox', 'adr', 'tick', 'status'];
const FOLDERS = SUFFIXES.map((x) => `proma-${x}`);
const MAX_DESCRIPTION = 1024;
const MAX_PROTOCOL_SECTION = 22;
const PROMPT_LINES_MAX = 10;

const read = (...parts) => readFileSync(join(REPO, ...parts), 'utf8');
const skillText = (folder) => read('skills', folder, 'SKILL.md');
const lineCount = (text) => text.replace(/\n$/, '').split('\n').length;

/** Split `---` frontmatter from the body; keys keep their raw (unquoted) value. */
function splitFrontmatter(text) {
  const m = /^---\n([\s\S]*?)\n---\n/.exec(text);
  assert.ok(m, 'file starts with a --- frontmatter block');
  const fields = new Map();
  for (const line of m[1].split('\n')) {
    const kv = /^([a-z][a-z-]*): (.*)$/.exec(line);
    assert.ok(kv, `frontmatter line is "key: value": ${line}`);
    assert.ok(!fields.has(kv[1]), `duplicate frontmatter key ${kv[1]}`);
    fields.set(kv[1], kv[2].replace(/^"(.*)"$/, '$1'));
  }
  return { fields, body: text.slice(m[0].length) };
}

/** Every `proma <cmd>` / `proma-cli <cmd>` mention, with the --flags that follow it on the same line. */
function commandMentions(text) {
  const mentions = [];
  text.split('\n').forEach((line, i) => {
    const re = /(?<![\w./-])proma(?:-cli)? ([a-z][a-z-]*)/g;
    const hits = [...line.matchAll(re)];
    hits.forEach((hit, k) => {
      const end = k + 1 < hits.length ? hits[k + 1].index : line.length;
      const tail = line.slice(hit.index + hit[0].length, end);
      const flags = [...tail.matchAll(/(?<![\w-])(--[a-z][a-z-]*)/g)].map((f) => f[1]);
      mentions.push({ line: i + 1, command: hit[1], flags });
    });
  });
  return mentions;
}

test('skills/ holds exactly the 8 proma-* folders, each with only SKILL.md', () => {
  assert.deepEqual(readdirSync(SKILLS_DIR).sort(), [...FOLDERS].sort());
  for (const folder of FOLDERS) {
    assert.ok(statSync(join(SKILLS_DIR, folder)).isDirectory(), `${folder} is a directory`);
    assert.deepEqual(readdirSync(join(SKILLS_DIR, folder)), ['SKILL.md'], `${folder} contains only SKILL.md`);
  }
});

test('frontmatter: only name and description, name equals the folder', () => {
  for (const folder of FOLDERS) {
    const { fields } = splitFrontmatter(skillText(folder));
    assert.deepEqual([...fields.keys()].sort(), ['description', 'name'], `${folder} frontmatter keys`);
    assert.equal(fields.get('name'), folder);
    const description = fields.get('description');
    assert.ok(description.length > 0, `${folder} description is not empty`);
    assert.ok(description.length <= MAX_DESCRIPTION, `${folder} description is ${description.length} chars`);
  }
});

test('descriptions say what the skill does and when to use it, without naming a harness', () => {
  for (const folder of FOLDERS) {
    const description = splitFrontmatter(skillText(folder)).fields.get('description');
    assert.match(description, /\bUse (when|to)\b/, `${folder} description says when to use it`);
    assert.doesNotMatch(description, /claude|codex|gemini|grok|antigravity|jules|\bpi\b|\$ARGUMENTS/i, `${folder} description is neutral`);
  }
});

test('each skill is at most the shipped skill budget and uses LF only', () => {
  for (const folder of FOLDERS) {
    const text = skillText(folder);
    assert.ok(lineCount(text) <= BUDGETS.skillLines, `${folder} has ${lineCount(text)} lines`);
    assert.ok(!text.includes('\r'), `${folder} has no CR characters`);
    assert.ok(text.endsWith('\n') && !text.endsWith('\n\n'), `${folder} ends with exactly one newline`);
  }
});

test('no harness-specific strings leak into skills', () => {
  for (const folder of FOLDERS) {
    const text = skillText(folder);
    assert.doesNotMatch(text, /\$ARGUMENTS/, `${folder}: $ARGUMENTS`);
    assert.doesNotMatch(text, /CLAUDE_PLUGIN_ROOT/, `${folder}: CLAUDE_PLUGIN_ROOT`);
    assert.doesNotMatch(text, /allowed-tools/, `${folder}: allowed-tools`);
    assert.doesNotMatch(text, /\/proma:/, `${folder}: v1 /proma: namespace`);
  }
});

test('CLAUDE.md is mentioned only by proma-init', () => {
  for (const folder of FOLDERS) {
    const mentions = /CLAUDE\.md/.test(skillText(folder));
    assert.equal(mentions, folder === 'proma-init', `${folder} CLAUDE.md mention`);
  }
});

test('every skill cites PROTOCOL sections that exist and states the CLI fallback chain once', () => {
  for (const folder of FOLDERS) {
    const text = skillText(folder);
    const cites = [...text.matchAll(/§(\d+)/g)].map((m) => Number(m[1]));
    assert.ok(cites.length > 0, `${folder} cites PROTOCOL sections`);
    for (const n of cites) assert.ok(n >= 1 && n <= MAX_PROTOCOL_SECTION, `${folder} cites §${n}`);
    assert.equal(text.split('npx -y proma-cli').length - 1, 1, `${folder} states the npx fallback exactly once`);
  }
});

test('every proma <command> a skill mentions is a registered command, and its flags are in that usage', async () => {
  let checked = 0;
  for (const folder of FOLDERS) {
    for (const { line, command, flags } of commandMentions(skillText(folder))) {
      assert.ok(Object.hasOwn(COMMANDS, command), `${folder}:${line} names unknown command "proma ${command}"`);
      const mod = await loadCommand(command);
      assert.ok(mod && typeof mod.usage === 'string', `${command} exports usage text`);
      for (const flag of flags) {
        assert.ok(mod.usage.includes(flag), `${folder}:${line} uses ${flag}, absent from "proma ${command}" usage`);
        checked += 1;
      }
    }
  }
  assert.ok(checked > 0, 'at least one flag was verified');
});

test('commandMentions finds commands, stops at the next mention and ignores paths and placeholders', () => {
  const found = commandMentions('run `proma tick --force`, then `npx -y proma-cli check --strict`; see proma/STATE.md and `proma <cmd>`');
  assert.deepEqual(found, [
    { line: 1, command: 'tick', flags: ['--force'] },
    { line: 1, command: 'check', flags: ['--strict'] },
  ]);
});

test('skills mention the commands the plan assigns them', () => {
  const expected = {
    'proma-init': ['init', 'check'],
    'proma-boot': ['tick-status', 'tick', 'check'],
    'proma-task': ['next-id', 'render', 'check'],
    'proma-epic': ['next-id', 'render', 'check'],
    'proma-inbox': ['next-id', 'render', 'check'],
    'proma-adr': ['next-id', 'check'],
    'proma-tick': ['tick', 'check'],
    'proma-status': ['render'],
  };
  for (const [folder, commands] of Object.entries(expected)) {
    const named = new Set(commandMentions(skillText(folder)).map((m) => m.command));
    for (const c of commands) assert.ok(named.has(c), `${folder} mentions proma ${c}`);
  }
});

test('proma-boot: git check first, Handoff consumption, relay guard', () => {
  const text = skillText('proma-boot');
  assert.match(text, /git status --porcelain -- proma\//);
  assert.ok(text.indexOf('git status --porcelain') < text.indexOf('proma tick'), 'git check comes before the tick');
  assert.match(text, /## Handoff/);
  assert.match(text, /mid-edit/);
  assert.match(text, /ask/i);
  assert.match(text, /last_agent/);
});

test('proma-tick runs the CLI then the ADR judgment step; proma-status reads STATE frontmatter', () => {
  const tick = skillText('proma-tick');
  assert.match(tick, /proma tick/);
  assert.match(tick, /ADR/);
  assert.ok(tick.indexOf('proma tick') < tick.indexOf('ADR candidate'), 'tick runs before the ADR scan');
  const status = skillText('proma-status');
  assert.match(status, /frontmatter/);
  assert.doesNotMatch(status, /`project:` read|project: \*\*/);
});

test('no skill commits on the user\'s behalf or re-describes a format the protocol owns', () => {
  for (const folder of FOLDERS) {
    const text = skillText(folder);
    assert.doesNotMatch(text, /git commit -|git push/, `${folder} does not run git commit or push`);
    assert.doesNotMatch(text, /^### (TASK|EPIC|IN|ADR)-/m, `${folder} embeds no record template`);
  }
});

test('context/PROMA.md is short, neutral, and byte-identical to rules/AGENTS.md', () => {
  const context = readFileSync(join(REPO, 'context', 'PROMA.md'));
  const rule = readFileSync(join(REPO, 'rules', 'AGENTS.md'));
  assert.ok(context.equals(rule), 'rules/AGENTS.md is a byte-identical copy');
  const text = context.toString('utf8');
  assert.ok(lineCount(text) <= PROMPT_LINES_MAX, `context has ${lineCount(text)} lines`);
  assert.ok(!text.includes('\r'), 'context uses LF');
  assert.match(text, /proma\//);
  assert.match(text, /AGENTS\.md/);
  assert.match(text, /npx -y proma-cli/);
  assert.match(text, /proma-\*/);
  assert.doesNotMatch(text, /CLAUDE|\$ARGUMENTS/);
  for (const { command } of commandMentions(text)) assert.ok(Object.hasOwn(COMMANDS, command), `context names unknown command ${command}`);
});
