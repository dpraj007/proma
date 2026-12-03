import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextId, isProvisional, provisionalSlug, nextProvisionalId } from '../../cli/lib/ids.mjs';
import { loadProject } from '../../cli/lib/project.mjs';
import { fixture, tempDir, writeTree } from './_helpers.mjs';

const rec = (id) => `### ${id} — t\n- status: open\n`;
function projectWith(files) {
  const { dir, cleanup } = tempDir();
  writeTree(dir, files);
  const model = loadProject(dir);
  cleanup();
  return model;
}

test('nextId on v2-valid matches the fixture README (TASK 009, IN 008, ADR 002, EPIC 04)', () => {
  const model = loadProject(fixture('v2-valid'));
  assert.equal(nextId(model, 'TASK'), 'TASK-009');
  assert.equal(nextId(model, 'IN'), 'IN-008');
  assert.equal(nextId(model, 'ADR'), 'ADR-002');
  assert.equal(nextId(model, 'EPIC'), 'EPIC-04');
});

test('nextId starts at 1 for an empty project and pads per prefix', () => {
  const model = projectWith({ 'proma/BACKLOG.md': '# BACKLOG\n' });
  assert.equal(nextId(model, 'TASK'), 'TASK-001');
  assert.equal(nextId(model, 'EPIC'), 'EPIC-01');
});

test('nextId handles gaps: the maximum plus one, not the first hole', () => {
  const model = projectWith({ 'proma/BACKLOG.md': `# B\n\n${rec('TASK-001')}\n${rec('TASK-007')}` });
  assert.equal(nextId(model, 'TASK'), 'TASK-008');
});

test('nextId counts archive-only maxima', () => {
  const model = projectWith({
    'proma/BACKLOG.md': `# B\n\n${rec('TASK-002')}`,
    'proma/archive/2026-11.md': `# Archive\n\n${rec('TASK-041')}\n${rec('IN-020')}`,
  });
  assert.equal(nextId(model, 'TASK'), 'TASK-042');
  assert.equal(nextId(model, 'IN'), 'IN-021');
});

test('nextId counts decisions filenames even if the file is empty', () => {
  const model = projectWith({ 'proma/decisions/ADR-014-use-x.md': '' });
  assert.equal(nextId(model, 'ADR'), 'ADR-015');
});

test('nextId ignores provisional IDs and widens past three digits', () => {
  const model = projectWith({
    'proma/BACKLOG.md': `# B\n\n${rec('TASK-bot-9')}\n${rec('TASK-999')}`,
  });
  assert.equal(nextId(model, 'TASK'), 'TASK-1000');
  const only = projectWith({ 'proma/BACKLOG.md': `# B\n\n${rec('TASK-bot-9')}` });
  assert.equal(nextId(only, 'TASK'), 'TASK-001');
});

test('nextId rejects a non-core prefix', () => {
  const model = projectWith({});
  assert.throws(() => nextId(model, 'OBS'), { code: 'E_ARGS' });
});

test('isProvisional', () => {
  assert.equal(isProvisional('TASK-bot-1'), true);
  assert.equal(isProvisional('IN-fixlogin-12'), true);
  assert.equal(isProvisional('TASK-014'), false);
  assert.equal(isProvisional('EPIC-bot-1'), false);
  assert.equal(isProvisional('nonsense'), false);
});

test('provisionalSlug follows section 7', () => {
  assert.equal(provisionalSlug('feat/Add-Login_Flow'), 'addloginflow');
  assert.equal(provisionalSlug('jules/12-fix'), 'x12fix');
  assert.equal(provisionalSlug('a-very-long-branch-name-here'), 'averylongbra');
  assert.equal(provisionalSlug('123456789012345'), 'x12345678901');
  assert.equal(provisionalSlug('---'), 'bot');
  assert.equal(provisionalSlug(''), 'bot');
  assert.equal(provisionalSlug(null), 'bot');
  assert.equal(provisionalSlug('main'), 'main');
  for (const b of ['feat/x', 'Ünï/çode', '9', 'a/b/c-D']) assert.match(provisionalSlug(b), /^[a-z][a-z0-9]{0,11}$/);
});

test('nextProvisionalId is one more than the highest n for that prefix and slug', () => {
  const model = projectWith({
    'proma/BACKLOG.md': `# B\n\n${rec('TASK-bot-1')}\n${rec('TASK-bot-4')}\n${rec('TASK-other-9')}\n${rec('TASK-020')}`,
    'proma/decisions/ADR-bot-2-use-y.md': '',
  });
  assert.equal(nextProvisionalId(model, 'TASK', 'bot'), 'TASK-bot-5');
  assert.equal(nextProvisionalId(model, 'TASK', 'fresh'), 'TASK-fresh-1');
  assert.equal(nextProvisionalId(model, 'ADR', 'bot'), 'ADR-bot-3');
  assert.equal(nextProvisionalId(model, 'IN', 'bot'), 'IN-bot-1');
});

test('nextProvisionalId rejects EPIC, bad slugs and unknown prefixes', () => {
  const model = projectWith({});
  assert.throws(() => nextProvisionalId(model, 'EPIC', 'bot'), { code: 'E_ARGS' });
  assert.throws(() => nextProvisionalId(model, 'TASK', 'Bad Slug'), { code: 'E_ARGS' });
  assert.throws(() => nextProvisionalId(model, 'TASK', '1abc'), { code: 'E_ARGS' });
  assert.throws(() => nextProvisionalId(model, 'XX', 'bot'), { code: 'E_ARGS' });
});
