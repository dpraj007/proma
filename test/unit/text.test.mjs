import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodeText, readText, readTextIfExists, serializeText, newText, normalizeEol } from '../../cli/lib/text.mjs';
import { tempDir, fixture } from './_helpers.mjs';

test('decodeText detects LF, CRLF and BOM and normalizes to LF', () => {
  assert.deepEqual(decodeText('a\nb\n'), { text: 'a\nb\n', eol: '\n', bom: false, mixed: false });
  assert.deepEqual(decodeText('a\r\nb\r\n'), { text: 'a\nb\n', eol: '\r\n', bom: false, mixed: false });
  assert.deepEqual(decodeText('﻿a\n'), { text: 'a\n', eol: '\n', bom: true, mixed: false });
  assert.deepEqual(decodeText(Buffer.from([0xef, 0xbb, 0xbf, 0x61, 0x0d, 0x0a])), {
    text: 'a\n', eol: '\r\n', bom: true, mixed: false,
  });
});

test('decodeText picks the dominant EOL and flags mixed files', () => {
  const r = decodeText('a\r\nb\r\nc\n');
  assert.equal(r.eol, '\r\n');
  assert.equal(r.mixed, true);
  const l = decodeText('a\nb\nc\r\n');
  assert.equal(l.eol, '\n');
  assert.equal(l.mixed, true);
  assert.equal(decodeText('no newline').eol, '\n');
});

test('serializeText restores EOL and BOM and never doubles CR', () => {
  assert.equal(serializeText({ text: 'a\nb\n', eol: '\r\n', bom: true }), '﻿a\r\nb\r\n');
  assert.equal(serializeText({ text: 'a\r\nb\n', eol: '\r\n', bom: false }), 'a\r\nb\r\n');
  assert.equal(serializeText({ text: 'a\nb', eol: '\n', bom: false }), 'a\nb');
});

test('new files use LF and no BOM', () => {
  assert.deepEqual(newText('x\r\ny\n'), { text: 'x\ny\n', eol: '\n', bom: false, mixed: false });
});

test('normalizeEol', () => {
  assert.equal(normalizeEol('a\r\nb\rc\n'), 'a\nb\rc\n');
});

test('readText round-trips real files byte for byte (CRLF + BOM fixture)', () => {
  const path = fixture('v1-drifty', 'proma', 'INBOX.md');
  const raw = readFileSync(path);
  const doc = readText(path);
  assert.equal(doc.bom, true);
  assert.equal(doc.eol, '\r\n');
  assert.ok(!doc.text.includes('\r'));
  assert.ok(!doc.text.startsWith('﻿'));
  assert.deepEqual(Buffer.from(serializeText(doc), 'utf8'), raw);
});

test('readText round-trips an LF fixture', () => {
  const path = fixture('v2-valid', 'proma', 'STATE.md');
  const doc = readText(path);
  assert.equal(doc.eol, '\n');
  assert.equal(doc.bom, false);
  assert.deepEqual(Buffer.from(serializeText(doc), 'utf8'), readFileSync(path));
});

test('readText throws PromaError for a missing file; readTextIfExists returns null', () => {
  const { dir, cleanup } = tempDir();
  try {
    const missing = join(dir, 'nope.md');
    assert.throws(() => readText(missing), (e) => e.code === 'E_NOT_FOUND' && e.details.path === missing);
    assert.equal(readTextIfExists(missing), null);
    writeFileSync(join(dir, 'a.md'), 'hi\n');
    assert.equal(readTextIfExists(join(dir, 'a.md')).text, 'hi\n');
    assert.throws(() => readText(dir), (e) => e.code === 'E_READ');
    assert.throws(() => readTextIfExists(dir), (e) => e.code === 'E_READ');
  } finally {
    cleanup();
  }
});
