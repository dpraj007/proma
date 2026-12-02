import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendLogLines, newestMentionDate } from '../../cli/lib/log.mjs';
import { loadProject } from '../../cli/lib/project.mjs';
import { slugify, parseAdrFilename, adrFilename } from '../../cli/lib/spec.mjs';
import { fixture } from './_helpers.mjs';

test('appendLogLines appends lines and fixes a missing trailing newline', () => {
  const entry = { date: '2026-12-02', agent: 'a/b', subject: 'TASK-001', event: 'closed', text: 'done' };
  assert.equal(appendLogLines('# LOG\n\n- x\n', [entry]), '# LOG\n\n- x\n- 2026-12-02 [a/b] TASK-001 closed — done\n');
  assert.equal(appendLogLines('# LOG\n- x', ['- raw line']), '# LOG\n- x\n- raw line\n');
  assert.equal(appendLogLines('same', []), 'same');
  assert.equal(appendLogLines('', ['- a']), '- a\n');
});

test('newestMentionDate finds whole-token mentions only', () => {
  const m = loadProject(fixture('v2-valid'));
  assert.equal(newestMentionDate(m.log, 'TASK-004'), '2026-12-01');
  assert.equal(newestMentionDate(m.log, 'IN-003'), '2026-12-02');
  assert.equal(newestMentionDate(m.log, 'TASK-00'), null);
  assert.equal(newestMentionDate(m.log, 'TASK-999'), null);
  assert.equal(newestMentionDate({ lines: [] }, 'TASK-001'), null);
});

test('slugify, parseAdrFilename and adrFilename', () => {
  assert.equal(slugify('Use the Stock Map Component!'), 'use-the-stock-map-component');
  assert.equal(slugify('  --Weird__title--  '), 'weird-title');
  assert.equal(slugify('x'.repeat(80)).length, 50);
  assert.equal(slugify('a'.repeat(49) + ' b'), 'a'.repeat(49));
  assert.deepEqual(parseAdrFilename('ADR-001-use-stock-map-component.md'), { id: 'ADR-001', slug: 'use-stock-map-component' });
  assert.deepEqual(parseAdrFilename('ADR-lhnorth-2-pick-radio.md'), { id: 'ADR-lhnorth-2', slug: 'pick-radio' });
  assert.equal(parseAdrFilename('notes.md'), null);
  assert.equal(parseAdrFilename('ADR-1-x.md'), null);
  assert.equal(adrFilename('ADR-003', 'Use X'), 'ADR-003-use-x.md');
});
