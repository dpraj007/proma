import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../../cli/lib/spec.mjs';
import { PromaError } from '../../cli/lib/errors.mjs';

test('constants are frozen', () => {
  assert.throws(() => { 'use strict'; S.ENUMS.taskStatus.push('x'); }, TypeError);
  assert.throws(() => { 'use strict'; S.TRANSITIONS.task.open = []; }, TypeError);
  assert.equal(Object.isFrozen(S.RULES[0]), true);
});

test('parseVersion and versionSkew', () => {
  assert.deepEqual(S.parseVersion('2.1'), { major: 2, minor: 1 });
  assert.equal(S.parseVersion('v2'), null);
  assert.equal(S.parseVersion(undefined), null);
  assert.equal(S.versionSkew('2.0', '2.0'), 'none');
  assert.equal(S.versionSkew('2.0', '2.1'), 'minor');
  assert.equal(S.versionSkew('3.0', '2.0'), 'major');
  assert.equal(S.versionSkew('x', '2.0'), 'invalid');
  assert.equal(S.PROTOCOL_VERSION, `${S.PROTOCOL_MAJOR}.${S.PROTOCOL_MINOR}`);
});

test('isTerminal', () => {
  assert.equal(S.isTerminal('task', 'done'), true);
  assert.equal(S.isTerminal('task', 'cancelled'), true);
  assert.equal(S.isTerminal('task', 'open'), false);
  assert.equal(S.isTerminal('epic', 'closed'), true);
  assert.equal(S.isTerminal('in', 'resolved'), true);
  assert.equal(S.isTerminal('in', 'answered'), false);
  assert.equal(S.isTerminal('adr', 'accepted'), false);
  assert.equal(S.isTerminal('nope', 'x'), false);
});

test('isLegalTransition', () => {
  assert.equal(S.isLegalTransition('task', 'open', 'in_progress'), true);
  assert.equal(S.isLegalTransition('task', 'in_progress', 'open'), true);
  assert.equal(S.isLegalTransition('task', 'done', 'open'), false);
  assert.equal(S.isLegalTransition('task', 'blocked', 'done'), false);
  assert.equal(S.isLegalTransition('task', 'open', 'open'), true);
  assert.equal(S.isLegalTransition('epic', 'pending_closure', 'open'), true);
  assert.equal(S.isLegalTransition('epic', 'open', 'closed'), false);
  assert.equal(S.isLegalTransition('in', 'open', 'resolved'), false);
  assert.equal(S.isLegalTransition('adr', 'accepted', 'superseded'), true);
  assert.equal(S.isLegalTransition('task', 'bogus', 'open'), false);
  assert.equal(S.isLegalTransition('unknown', 'a', 'b'), false);
});

test('parseId classifies every kind', () => {
  assert.deepEqual(S.parseId('TASK-014'), { id: 'TASK-014', kind: 'final', prefix: 'TASK', type: 'task', number: 14 });
  assert.equal(S.parseId('EPIC-02').kind, 'final');
  assert.equal(S.parseId('EPIC-2').kind, 'bad');
  assert.equal(S.parseId('TASK-9').kind, 'bad');
  assert.equal(S.parseId('TASK-1000').number, 1000);
  assert.deepEqual(S.parseId('TASK-lhnorth-1'), {
    id: 'TASK-lhnorth-1', kind: 'provisional', prefix: 'TASK', type: 'task', slug: 'lhnorth', n: 1,
  });
  assert.equal(S.parseId('IN-bot-12').kind, 'provisional');
  assert.equal(S.parseId('ADR-x1-3').kind, 'provisional');
  assert.equal(S.parseId('EPIC-bot-1').kind, 'bad');
  assert.equal(S.parseId('TASK-1abc-1').kind, 'bad');
  assert.equal(S.parseId('TASK-bot-0').kind, 'bad');
  assert.deepEqual(S.parseId('OBS-001'), { id: 'OBS-001', kind: 'custom', prefix: 'OBS', type: null });
  assert.equal(S.parseId('hello').kind, 'unknown');
  assert.equal(S.parseId(undefined).kind, 'unknown');
  assert.equal(S.parseId('').prefix, null);
});

test('formatId pads to the per-prefix minimum width', () => {
  assert.equal(S.formatId('TASK', 9), 'TASK-009');
  assert.equal(S.formatId('TASK', 1234), 'TASK-1234');
  assert.equal(S.formatId('EPIC', 4), 'EPIC-04');
  assert.equal(S.formatId('IN', 8), 'IN-008');
  assert.equal(S.formatId('XX', 5), 'XX-005');
});

test('compareIds orders numerically, finals before provisionals', () => {
  const ids = ['TASK-1000', 'TASK-009', 'TASK-b-2', 'TASK-b-10', 'TASK-a-1', 'IN-003', 'EPIC-02', 'ADR-001', 'zzz', 'OBS-002', 'OBS-001'];
  assert.deepEqual([...ids].sort(S.compareIds), [
    'ADR-001', 'EPIC-02', 'IN-003', 'OBS-001', 'OBS-002', 'TASK-009', 'TASK-1000', 'TASK-a-1', 'TASK-b-2', 'TASK-b-10', 'zzz',
  ]);
  assert.equal(S.compareIds('TASK-001', 'TASK-001'), 0);
});

test('heading and field regexes', () => {
  assert.ok(S.HEADING_RE.test('### TASK-014 — Add login rate limit'));
  assert.ok(!S.HEADING_RE.test('### TASK-014 - Add login rate limit'));
  assert.ok(!S.HEADING_RE.test('#### TASK-014 — x'));
  assert.deepEqual(S.FIELD_LINE_RE.exec('- note: a: b  ').slice(1), ['note', 'a: b']);
  assert.equal(S.FIELD_LINE_RE.test('- Status: open'), false);
  assert.equal(S.FIELD_LINE_RE.test('- status:'), false);
  assert.equal(S.FIELD_LINE_RE.test('- status:open'), false);
});

test('agent id and archive name regexes', () => {
  assert.ok(S.AGENT_ID_RE.test('claude-code/opus-5.5'));
  assert.ok(S.AGENT_ID_RE.test('codex/gpt-5.5'));
  assert.ok(S.AGENT_ID_RE.test('x/unknown'));
  assert.ok(!S.AGENT_ID_RE.test('Codex GPT 5.5'));
  assert.ok(!S.AGENT_ID_RE.test('unknown'));
  assert.ok(S.ARCHIVE_NAME_RE.test('2026-11.md'));
  assert.ok(!S.ARCHIVE_NAME_RE.test('2026-13.md'));
  assert.ok(!S.ARCHIVE_NAME_RE.test('november.md'));
});

test('parseLogLine and formatLogLine round-trip', () => {
  const line = '- 2026-12-02 [codex/gpt-5.5] TASK-014 closed — limiter merged';
  const parsed = S.parseLogLine(line);
  assert.deepEqual(parsed, { date: '2026-12-02', agent: 'codex/gpt-5.5', subject: 'TASK-014', event: 'closed', text: 'limiter merged' });
  assert.equal(S.formatLogLine(parsed), line);
  assert.equal(S.formatLogLine({ date: '2026-12-02', agent: 'a/b', event: 'tick', text: 'x' }), '- 2026-12-02 [a/b] - tick — x');
  assert.equal(S.parseLogLine('- 2026-12-02 codex finished'), null);
});

test('ruleInfo and RULE_NAMES', () => {
  assert.equal(S.ruleInfo('provisional-id').strict, 'error');
  assert.equal(S.ruleInfo('nope'), undefined);
  assert.equal(S.RULE_NAMES.length, 41);
  assert.equal(new Set(S.RULE_NAMES).size, 41);
});

test('field tables only reference known enums and prefixes', () => {
  for (const fields of Object.values(S.FIELDS)) {
    for (const def of Object.values(fields)) {
      if (def.kind === 'enum') assert.ok(S.ENUMS[def.enum]);
      if (def.prefix) assert.ok(S.CORE_PREFIXES.includes(def.prefix));
    }
  }
});

test('PromaError carries a code and frozen details', () => {
  const e = new PromaError('E_X', 'boom', { a: 1 });
  assert.equal(e.code, 'E_X');
  assert.equal(e.name, 'PromaError');
  assert.ok(e instanceof Error);
  assert.equal(Object.isFrozen(e.details), true);
});

test('protocolMarker reads the version from the first line of a vendored PROTOCOL.md', () => {
  assert.equal(S.protocolMarker('<!-- proma-protocol: 2.1 -->\n# ProMa'), '2.1');
  assert.equal(S.protocolMarker('<!-- proma-protocol: 2.1 -->'), '2.1');
  assert.equal(S.protocolMarker('# ProMa\n<!-- proma-protocol: 2.1 -->'), null, 'only the first line counts');
  assert.equal(S.protocolMarker(''), null);
  assert.equal(S.PATHS.geminiMd, 'GEMINI.md');
});
