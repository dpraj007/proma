// Finding 8: the Gemini settings merge must not silently rewrite data it does not touch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import init from '../../cli/commands/init.mjs';
import { mergeGemini, unmergeGemini } from '../../cli/lib/gemini-settings.mjs';
import { lossyReasons } from '../../cli/lib/json-scan.mjs';
import { decodeText } from '../../cli/lib/text.mjs';
import { tempDir, writeTree } from './_helpers.mjs';

const f = (s) => decodeText(s);

test('lossyReasons flags big integers, odd number spellings and duplicate keys, and only those', () => {
  assert.deepEqual(lossyReasons('{"a": 1, "b": [2.5, -3, 1e0]}').length, 1, '1e0 would become 1');
  assert.match(lossyReasons('{"id": 9007199254740993}')[0], /9007199254740993/);
  assert.match(lossyReasons('{"v": 1.0}')[0], /1\.0/);
  assert.match(lossyReasons('{"v": 1.50}')[0], /1\.50/);
  assert.match(lossyReasons('{"v": -0}')[0], /-0/);
  assert.match(lossyReasons('{"a": 1, "a": 2}')[0], /duplicate key "a"/);
  assert.match(lossyReasons('{"o": {"k": 1, "k": 2}}')[0], /duplicate key "k"/);
  assert.deepEqual(lossyReasons('{"a": 1, "o": {"a": 2}, "s": "1.0 and \\"x\\": 9007199254740993", "n": [1, 2.5, -7, 0, 12345678901234]}'), []);
  assert.deepEqual(lossyReasons('{"x": {"a": 1}, "y": {"a": 2}}'), []);
  assert.deepEqual(lossyReasons('{"a": 9007199254740991}'), []);
});

for (const [label, raw] of [
  ['a big integer', '{"id": 9007199254740993, "context": {"fileName": "GEMINI.md"}}\n'],
  ['a float spelled 1.0', '{"version": 1.0}\n'],
  ['a duplicate key', '{"theme": "dark", "theme": "light"}\n'],
]) {
  test(`mergeGemini refuses to rewrite settings with ${label} and prints manual steps`, () => {
    const m = mergeGemini(f(raw));
    assert.equal(m.status, 'invalid');
    assert.equal(m.content, null);
    assert.match(m.message, /not modified/);
    assert.match(m.message, /"fileName": \["AGENTS\.md", "GEMINI\.md"\]/);
  });

  test(`unmergeGemini refuses settings with ${label} too`, () => {
    const un = unmergeGemini(f(raw.replace('{', '{"context": {"fileName": ["AGENTS.md", "GEMINI.md"]}, ')), null);
    assert.equal(un.status, 'invalid');
    assert.match(un.message, /by hand/);
  });
}

test('a lossless settings file is still merged', () => {
  const m = mergeGemini(f('{"a": 1, "o": {"k": 2.5}, "context": {"fileName": "GEMINI.md"}}\n'));
  assert.equal(m.status, 'update');
});

test('init leaves lossy settings byte-identical and warns', async () => {
  const { dir, cleanup } = tempDir();
  try {
    const raw = '{"id": 12345678901234567890}\n';
    writeTree(dir, { '.gemini/settings.json': raw });
    let err = '';
    const code = await init.run(['App'], { cwd: dir, env: { PROMA_TODAY: '2026-12-02' }, stdout: () => {}, stderr: (s) => { err += s; } });
    assert.equal(code, 0);
    assert.equal(readFileSync(join(dir, '.gemini', 'settings.json'), 'utf8'), raw);
    assert.match(err, /12345678901234567890/);
    assert.equal(existsSync(join(dir, 'proma', '.backup')), false, 'no backup for a file that was not touched');
  } finally { cleanup(); }
});
