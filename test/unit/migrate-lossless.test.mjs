// The key migrate test: nothing in a v1 project may disappear (PROTOCOL Appendix B).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fixture, tempCopy } from './_helpers.mjs';
import { proma, missingItems, itemsOf } from './migrate-support.mjs';

for (const name of ['v1-clean', 'v1-drifty']) {
  test(`lossless: every ${name} value, cell and body line survives migrate --write`, async () => {
    const tmp = tempCopy(fixture(name));
    try {
      const r = await proma(['migrate', '--write'], tmp.dir);
      assert.equal(r.code, 0, r.out + r.err);
      assert.deepEqual(missingItems(fixture(name), tmp.dir), []);
    } finally {
      tmp.cleanup();
    }
  });
}

test('lossless checker: it notices a value that was removed from the output', async () => {
  const tmp = tempCopy(fixture('v1-drifty'));
  try {
    await proma(['migrate', '--write'], tmp.dir);
    const path = join(tmp.dir, 'proma', 'BACKLOG.md');
    writeFileSync(path, readFileSync(path, 'utf8').replace('Idle draw fell from 11 mA to 3 mA', 'GONE'));
    const missing = missingItems(fixture('v1-drifty'), tmp.dir);
    assert.ok(missing.some((m) => m.includes('Idle draw fell from 11 mA to 3 mA')), missing.join('\n'));
  } finally {
    tmp.cleanup();
  }
});

test('lossless checker: item extraction splits fields, cells and lines', () => {
  const items = itemsOf('proma/X.md', '- **Date opened:** 2026-11-10\n| ID | Title |\n|---|---|\n| T-1 | Hello |\n\nplain line');
  assert.deepEqual(items.map((i) => i.kind), ['field', 'header', 'cell', 'cell', 'line']);
  assert.equal(items[0].key, 'date_opened');
});
