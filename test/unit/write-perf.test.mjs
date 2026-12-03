// Linear-time guards on adversarial input (time-bounded; generous limits, the old code was 5-50x over).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fencedMask } from '../../cli/lib/finalize.mjs';
import { findBlock, removeBlock, removeLine, hasImportLine } from '../../cli/lib/inject.mjs';
import { appendRecord, parseRecords } from '../../cli/lib/records.mjs';
import { lossyReasons } from '../../cli/lib/json-scan.mjs';
import { cleanLine } from '../../cli/lib/text.mjs';
import { budget } from './_perf.mjs';

const BUDGET_MS = budget(1000);
function timed(label, fn) {
  const start = performance.now();
  const value = fn();
  const ms = performance.now() - start;
  assert.ok(ms < BUDGET_MS, `${label} took ${ms.toFixed(0)} ms (budget ${BUDGET_MS})`);
  return value;
}

test('fencedMask: a very long fence marker is not recompiled into a RegExp for every line inside the fence', () => {
  const len = 30000;
  const lines = ['`'.repeat(len), ...Array(50000).fill(`${'`'.repeat(len - 1)} x`), '`'.repeat(len)];
  const mask = timed('fencedMask', () => fencedMask(lines));
  assert.equal(mask.every(Boolean), true);
});

test('fencedMask: closing rules are unchanged (indent up to 3, longer run, trailing blanks, same character)', () => {
  const lines = ['~~~', '   ~~~~ \t', 'after', '```', '~~~', '````', '```', '```` ', 'x'];
  assert.deepEqual(fencedMask(lines), [true, true, false, true, true, true, true, true, false]);
  assert.deepEqual(fencedMask(['```', '    ```', 'still in']), [true, true, true], '4 spaces of indent do not close');
  assert.deepEqual(fencedMask(['```', '``` x', 'in']), [true, true, true], 'text after the fence does not close');
  assert.deepEqual(fencedMask(['````', '```', 'in']), [true, true, true], 'a shorter run does not close');
});

test('appendRecord: a long run of newlines inside the record text is linear', () => {
  const text = `### TASK-001 — x\n- status: open\n${'\n'.repeat(60000)}tail`;
  timed('appendRecord', () => {
    try {
      appendRecord(parseRecords('# T\n'), text);
    } catch (err) {
      assert.equal(err.code, 'E_BAD_RECORD');
    }
  });
});

test('appendRecord: trailing newlines are still trimmed', () => {
  const doc = appendRecord(parseRecords('# T\n'), '### TASK-001 — x\n- status: open\n\n\n');
  assert.equal(doc.records.length, 1);
  assert.equal(doc.records[0].fields.length, 1);
});

test('findBlock / removeBlock stay linear on pathological sentinel lines', () => {
  const spaces = `<!-- PROMA:START -->${' '.repeat(300000)}x\n`;
  assert.equal(timed('spaces', () => findBlock(spaces)), null);
  const many = `${`<!-- PROMA:START -->${' '.repeat(40)}x\n`.repeat(30000)}`;
  assert.equal(timed('many', () => findBlock(many)), null);
  const partial = '<!-- PROMA:START v'.repeat(60000);
  assert.equal(timed('partial', () => findBlock(partial)), null);
  const open = `<!-- PROMA:START -->\n${'x\n'.repeat(400000)}`;
  assert.equal(timed('unterminated', () => findBlock(open)).unterminated, true);
  assert.equal(timed('remove', () => removeBlock(open)), null);
});

test('findBlock keeps its contract: versions, trailing blanks, offsets', () => {
  const t = 'a\n<!-- PROMA:START v2 -->  \t\nbody\n<!-- PROMA:END -->\t\nz\n';
  const f = findBlock(t);
  assert.deepEqual([f.version, f.unterminated], ['2', false]);
  assert.equal(t.slice(f.start, f.end), '<!-- PROMA:START v2 -->  \t\nbody\n<!-- PROMA:END -->');
  assert.equal(findBlock('<!-- PROMA:START -->\nx\n<!-- PROMA:END -->\n').version, null);
  assert.equal(findBlock('<!-- PROMA:START v12 -->\n<!-- PROMA:END -->').version, '12');
  for (const bad of ['<!-- PROMA:START v -->', '<!-- PROMA:START vx -->', '<!-- PROMA:START-->', ' <!-- PROMA:START -->', '<!-- PROMA:START --> x']) {
    assert.equal(findBlock(`${bad}\n`), null, bad);
  }
  assert.equal(findBlock('<!-- PROMA:START -->\n<!-- PROMA:END --> x').unterminated, true);
});

test('line helpers on a huge document stay fast', () => {
  const text = `${'a line of prose\n'.repeat(200000)}@AGENTS.md\n`;
  assert.equal(timed('hasImportLine', () => hasImportLine(text)), true);
  assert.equal(timed('removeLine', () => removeLine(text, '@AGENTS.md')).endsWith('prose\n'), true);
});

test('json scan and cleanLine stay linear on long inputs', () => {
  assert.deepEqual(timed('json', () => lossyReasons(`{"a": [${'1, '.repeat(200000)}2]}`)), []);
  assert.equal(timed('cleanLine', () => cleanLine(`${' \t'.repeat(500000)}x`)), 'x');
});
