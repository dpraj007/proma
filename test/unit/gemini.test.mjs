// gemini-settings.mjs: merge and unmerge .gemini/settings.json (decision D2).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mergeGemini, unmergeGemini, recordFromMerge, parseInstallRecord, serializeInstallRecord,
} from '../../cli/lib/gemini-settings.mjs';
import { decodeText } from '../../cli/lib/text.mjs';

const f = (s) => decodeText(s);
const names = (content) => JSON.parse(content).context.fileName;

test('absent settings: creates context.fileName with AGENTS.md and GEMINI.md', () => {
  const m = mergeGemini(null);
  assert.equal(m.status, 'create');
  assert.deepEqual(names(m.content), ['AGENTS.md', 'GEMINI.md']);
  assert.ok(m.content.endsWith('\n'));
});

test('string value becomes an array that keeps the original first', () => {
  const m = mergeGemini(f('{"context":{"fileName":"GEMINI.md"},"theme":"dark"}\n'));
  assert.equal(m.status, 'update');
  assert.deepEqual(names(m.content), ['GEMINI.md', 'AGENTS.md']);
  assert.equal(JSON.parse(m.content).theme, 'dark');
});

test('array value gets only the missing entries and nothing twice', () => {
  const m = mergeGemini(f('{"context":{"fileName":["CONTEXT.md","AGENTS.md"],"other":1}}'));
  assert.deepEqual(names(m.content), ['CONTEXT.md', 'AGENTS.md', 'GEMINI.md']);
  assert.equal(JSON.parse(m.content).context.other, 1);
  const again = mergeGemini(f(m.content));
  assert.equal(again.status, 'noop');
});

test('missing context object is added, other keys and order are kept', () => {
  const m = mergeGemini(f('{\n\t"a": 1,\n\t"b": {"x": true}\n}\n'));
  const obj = JSON.parse(m.content);
  assert.deepEqual(Object.keys(obj), ['a', 'b', 'context']);
  assert.ok(m.content.includes('\n\t"a"'), 'tab indent kept');
});

test('CRLF and BOM are preserved', () => {
  const m = mergeGemini(f('﻿{\r\n  "a": 1\r\n}\r\n'));
  assert.ok(m.content.startsWith('﻿{\r\n'));
  assert.equal(/[^\r]\n/.test(m.content), false);
});

test('JSONC (comments, trailing commas) is never written and gives manual instructions', () => {
  const m = mergeGemini(f('{\n  // theme\n  "a": 1,\n}\n'));
  assert.equal(m.status, 'invalid');
  assert.equal(m.content, null);
  assert.match(m.message, /"fileName": \["AGENTS.md", "GEMINI.md"\]/);
});

test('unsupported shapes are refused rather than rewritten', () => {
  for (const raw of ['[]', 'null', '{"context":5}', '{"context":{"fileName":7}}', '{"context":{"fileName":[1]}}']) {
    assert.equal(mergeGemini(f(raw)).status, 'invalid', raw);
  }
});

test('unmerge restores the original with a record (string, array, absent key)', () => {
  const cases = ['{"context":{"fileName":"GEMINI.md"},"theme":"dark"}\n', '{"context":{"fileName":["X.md"]}}\n', '{"a":1}\n', '{"context":{"other":1}}\n'];
  for (const raw of cases) {
    const merged = mergeGemini(f(raw));
    const rec = recordFromMerge(f(raw), merged);
    const un = unmergeGemini(f(merged.content), rec);
    assert.equal(un.status, 'update', raw);
    assert.deepEqual(JSON.parse(un.content), JSON.parse(raw), raw);
  }
});

test('unmerge deletes a settings file that ProMa created', () => {
  const merged = mergeGemini(null);
  const rec = recordFromMerge(null, merged);
  assert.equal(unmergeGemini(f(merged.content), rec).status, 'delete');
});

test('unmerge without a record strips both entries and prunes empties', () => {
  const un = unmergeGemini(f('{"context":{"fileName":["AGENTS.md","GEMINI.md","K.md"]},"a":1}'), null);
  assert.deepEqual(names(un.content), ['K.md']);
  const un2 = unmergeGemini(f('{"context":{"fileName":["AGENTS.md","GEMINI.md"]},"a":1}'), null);
  assert.deepEqual(JSON.parse(un2.content), { a: 1 });
  assert.equal(unmergeGemini(f('{"a":1}'), null).status, 'noop');
});

test('unmerge keeps user edits made after install (record no longer matches)', () => {
  const rec = { createdFile: false, hadContext: true, hadFileName: true, original: 'GEMINI.md', written: ['GEMINI.md', 'AGENTS.md'] };
  const un = unmergeGemini(f('{"context":{"fileName":["GEMINI.md","AGENTS.md","Y.md"]}}'), rec);
  assert.deepEqual(names(un.content), ['Y.md']);
});

test('unmerge refuses unparseable JSON', () => {
  assert.equal(unmergeGemini(f('{ // c\n}'), null).status, 'invalid');
});

test('install record round trips and tolerates garbage', () => {
  const rec = { gemini: { createdFile: true } };
  assert.deepEqual(parseInstallRecord(serializeInstallRecord(rec)), rec);
  assert.deepEqual(parseInstallRecord('not json'), {});
  assert.deepEqual(parseInstallRecord(null), {});
  assert.deepEqual(parseInstallRecord('[1]'), {});
});
