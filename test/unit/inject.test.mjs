// inject.mjs: AGENTS.md block and `@AGENTS.md` import planning (pure string work).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  shippedBlock, blockHash, knownHashes, findBlock, planAgents, removeBlock,
  planImport, appendLine, removeLine, hasImportLine, agentsChanges, importChanges,
} from '../../cli/lib/inject.mjs';
import { decodeText } from '../../cli/lib/text.mjs';
import { fixture } from './_helpers.mjs';

const BLOCK = shippedBlock();
const file = (s) => decodeText(s);
const V1 = readFileSync(fixture('v1-clean', 'CLAUDE.md'), 'utf8');

test('shippedBlock is spec/agents-block.md and is a known hash', () => {
  assert.ok(BLOCK.startsWith('<!-- PROMA:START v2 -->'));
  assert.ok(BLOCK.endsWith('<!-- PROMA:END -->'));
  assert.ok(knownHashes().has(blockHash(BLOCK)));
});

test('findBlock detects v1, v2, none, unterminated and ignores mid-line sentinels', () => {
  assert.equal(findBlock('plain\n'), null);
  assert.equal(findBlock('see `<!-- PROMA:START v2 -->` in prose\n'), null);
  const v1 = findBlock(decodeText(V1).text);
  assert.equal(v1.version, null);
  assert.equal(v1.unterminated, false);
  assert.equal(findBlock(`x\n${BLOCK}\n`).version, '2');
  assert.equal(findBlock('<!-- PROMA:START v2 -->\nno end').unterminated, true);
});

test('planAgents creates the file when absent', () => {
  const p = planAgents(null);
  assert.equal(p.action, 'create');
  assert.equal(p.content, `${BLOCK}\n`);
});

test('planAgents inserts at the very top when there is no H1', () => {
  const p = planAgents(file('Some rules.\n'));
  assert.equal(p.action, 'insert');
  assert.equal(p.content, `${BLOCK}\n\nSome rules.\n`);
});

test('planAgents inserts after a leading H1 and its blank line', () => {
  const p = planAgents(file('# Repo\n\nSome rules.\n'));
  assert.equal(p.content, `# Repo\n\n${BLOCK}\n\nSome rules.\n`);
  const noBlank = planAgents(file('# Repo\nSome rules.\n'));
  assert.equal(noBlank.content, `# Repo\n${BLOCK}\n\nSome rules.\n`);
});

test('planAgents is a no-op when the v2 block equals the shipped block', () => {
  const p = planAgents(file(`# Repo\n\n${BLOCK}\n\nrest\n`));
  assert.equal(p.action, 'noop');
  assert.equal(p.content, null);
});

test('planAgents replaces a known previous block in place', () => {
  const old = BLOCK.replace('3 failed attempts', 'three failed attempts');
  const known = new Set([blockHash(BLOCK), blockHash(old)]);
  const p = planAgents(file(`head\n\n${old}\n\ntail\n`), { known });
  assert.equal(p.action, 'replace');
  assert.equal(p.content, `head\n\n${BLOCK}\n\ntail\n`);
});

test('planAgents refuses to overwrite a hand-edited block and proposes a .proma-new', () => {
  const edited = BLOCK.replace('Every session', 'Each session');
  const p = planAgents(file(`head\n${edited}\ntail\n`));
  assert.equal(p.action, 'conflict');
  assert.equal(p.content, null);
  assert.equal(p.proposed, `head\n${BLOCK}\ntail\n`);
});

test('planAgents replaces a v1 block in place', () => {
  const p = planAgents(file(V1));
  assert.equal(p.action, 'replace');
  assert.ok(p.content.includes('<!-- PROMA:START v2 -->'));
  assert.ok(!p.content.includes('Project Manager for Lighthouse'));
  assert.ok(p.content.includes('## Notes for humans'));
});

test('planAgents leaves an unterminated or newer-version block alone', () => {
  const a = planAgents(file('<!-- PROMA:START v2 -->\nno end\n'));
  assert.equal(a.action, 'skip');
  assert.match(a.warnings[0], /unterminated/i);
  const b = planAgents(file(`${BLOCK.replace('START v2', 'START v3')}\n`));
  assert.equal(b.action, 'skip');
  assert.match(b.warnings[0], /v3/);
});

test('planAgents preserves CRLF and BOM', () => {
  const raw = '﻿# Repo\r\n\r\nSome rules.\r\n';
  const p = planAgents(decodeText(raw));
  assert.ok(p.content.startsWith('﻿# Repo\r\n\r\n<!-- PROMA:START v2 -->\r\n'));
  assert.equal(/[^\r]\n/.test(p.content), false);
  assert.ok(p.content.endsWith('Some rules.\r\n'));
});

test('planAgents warns when the block starts after 20 KiB, not when it is inserted on top', () => {
  const big = 'user content line\n'.repeat(1800); // ~30 KB
  assert.ok(big.length > 30000);
  const inserted = planAgents(file(big));
  assert.deepEqual(inserted.warnings, []);
  const late = planAgents(file(`${big}\n${BLOCK}\n`));
  assert.equal(late.action, 'noop');
  assert.match(late.warnings[0], /20 KiB/);
});

test('removeBlock reverses every insertion shape byte for byte', () => {
  for (const orig of ['rules\n', '# Repo\n\nrules\n', '# Repo\nrules\n', '# Repo\n', '', 'x\n\ny\n']) {
    const p = planAgents(orig === '' ? null : file(orig));
    assert.equal(removeBlock(p.content), orig, JSON.stringify(orig));
  }
  assert.equal(removeBlock('no block here\n'), null);
});

test('removeBlock drops the blank line before a block at the end of the file', () => {
  assert.equal(removeBlock(`user\n\n${BLOCK}\n`), 'user\n');
});

test('line helpers are idempotent and reversible', () => {
  assert.equal(appendLine('', 'x'), 'x\n');
  assert.equal(appendLine('a\n', 'x'), 'a\nx\n');
  assert.equal(appendLine('a', 'x'), 'a\nx');
  for (const orig of ['', 'a\n', 'a', 'a\nb\n']) assert.equal(removeLine(appendLine(orig, 'x'), 'x'), orig);
  assert.equal(hasImportLine('a\n@AGENTS.md\n'), true);
  assert.equal(hasImportLine('a @AGENTS.md b\n'), false);
});

test('planImport: create only on demand', () => {
  assert.equal(planImport(null, { create: false }).action, 'skip');
  const c = planImport(null, { create: true });
  assert.equal(c.action, 'create');
  assert.equal(c.content, '@AGENTS.md\n');
});

test('planImport appends the line once and keeps prose', () => {
  const p = planImport(file('# Notes\n\nprose\n'), { create: false });
  assert.equal(p.action, 'append');
  assert.equal(p.content, '# Notes\n\nprose\n@AGENTS.md\n');
  assert.equal(planImport(file(p.content), { create: true }).action, 'noop');
});

test('planImport replaces a v1 block with the single import line and keeps prose', () => {
  const p = planImport(file(V1), { create: false });
  assert.equal(p.action, 'replace');
  assert.equal(p.content.match(/@AGENTS\.md/g).length, 1);
  assert.ok(p.content.includes('## Style'));
  assert.ok(p.content.includes('## Notes for humans'));
  assert.ok(!p.content.includes('PROMA:'));
  assert.equal(planImport(file(p.content), { create: false }).action, 'noop');
});

test('planImport removes a block without duplicating an existing import line', () => {
  const p = planImport(file(`@AGENTS.md\n\n${BLOCK}\n\ntail\n`), { create: false });
  assert.equal(p.content.match(/@AGENTS\.md/g).length, 1);
  assert.ok(!p.content.includes('PROMA:'));
});

test('planImport preserves CRLF and BOM when appending', () => {
  const p = planImport(decodeText('﻿a\r\nb\r\n'), { create: false });
  assert.equal(p.content, '﻿a\r\nb\r\n@AGENTS.md\r\n');
});

test('planImport warns about an unterminated block but still adds the import', () => {
  const p = planImport(file('x\n<!-- PROMA:START -->\nno end\n'), { create: false });
  assert.equal(p.action, 'append');
  assert.match(p.warnings[0], /unterminated/i);
});

test('changes: agentsChanges writes a .bak next to a modified file', () => {
  const c = agentsChanges(file('rules\n'));
  assert.deepEqual(c.files.map((f) => f.path).sort(), ['AGENTS.md', 'AGENTS.md.bak']);
  assert.equal(c.files.find((f) => f.path === 'AGENTS.md.bak').content, 'rules\n');
  assert.deepEqual(agentsChanges(null).files.map((f) => f.path), ['AGENTS.md']);
  assert.deepEqual(agentsChanges(file(`${BLOCK}\n`)).files, []);
});

test('changes: a conflict writes AGENTS.md.proma-new and a note, never AGENTS.md', () => {
  const c = agentsChanges(file(`${BLOCK.replace('Every session', 'Each session')}\n`));
  assert.deepEqual(c.files.map((f) => f.path), ['AGENTS.md.proma-new']);
  assert.match(c.notes.join('\n'), /proma-new/);
});

test('changes: importChanges leaves untouched files alone', () => {
  assert.deepEqual(importChanges('CLAUDE.md', null, false).files, []);
  const c = importChanges('CLAUDE.md', file('x\n'), false);
  assert.deepEqual(c.files.map((f) => f.path), ['CLAUDE.md', 'CLAUDE.md.bak']);
});
