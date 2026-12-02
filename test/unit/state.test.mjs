import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseState, replaceSection, setFlags, setHandoff, sortFlags } from '../../cli/lib/state.mjs';
import { fixture, readLf } from './_helpers.mjs';

const VALID = readLf(fixture('v2-valid', 'proma', 'STATE.md'));

test('parses flags and handoff of v2-valid with absolute line numbers', () => {
  const st = parseState(VALID);
  assert.deepEqual(st.frontmatter.errors, []);
  assert.deepEqual(st.flags.entries, [
    { color: 'red', id: 'IN-007', reason: 'unanswered 9d', line: 14 },
    { color: 'yellow', id: 'IN-004', reason: 'unanswered 4d', line: 15 },
  ]);
  assert.equal(st.flags.line, 13);
  assert.equal(st.flags.none, false);
  assert.deepEqual(st.handoff.values, {
    agent: 'codex/gpt-5.5', task: 'TASK-004', state: 'clean',
    next: 'wire the retry backoff into the uplink loop, then add the timeout test', uncommitted: 'none',
  });
  assert.equal(st.handoff.line, 17);
  assert.equal(st.handoff.fields[0].line, 18);
  assert.deepEqual(st.sections, [{ title: 'Flags', line: 13 }, { title: 'Handoff', line: 17 }]);
  assert.deepEqual(st.handoff.errors, []);
  assert.ok(st.body.startsWith('# STATE — Lighthouse'));
});

test('bad-handoff fixture: the invalid value is still parsed (validation is check)', () => {
  const st = parseState(readLf(fixture('v2-invalid', 'bad-handoff', 'proma', 'STATE.md')));
  assert.equal(st.handoff.values.state, 'dirty');
  assert.equal(st.handoff.fields.find((f) => f.key === 'state').line, 20);
});

test('- none flags, missing sections and bad lines', () => {
  const text = '---\na: 1\n---\n# S\n\n## Flags\n- none\n\n## Handoff\n- agent: x/y\n- agent: z/w\nnot a field\n- Bad: 1\n';
  const st = parseState(text);
  assert.equal(st.flags.none, true);
  assert.deepEqual(st.flags.entries, []);
  assert.deepEqual(st.handoff.errors.map((e) => [e.rule, e.line]), [['duplicate-key', 11], ['bad-handoff', 12], ['bad-handoff', 13]]);
  assert.equal(st.handoff.values.agent, 'x/y');
  const bare = parseState('---\na: 1\n---\n# S\n');
  assert.equal(bare.flags.present, false);
  assert.equal(bare.handoff.present, false);
  const bad = parseState('---\na: 1\n---\n## Flags\n- purple: IN-1 — x\n');
  assert.deepEqual(bad.flags.errors, [{ line: 5, message: 'bad flag line: - purple: IN-1 — x' }]);
});

test('an absent frontmatter still parses the body from line 1', () => {
  const st = parseState('# S\n\n## Flags\n- none\n');
  assert.equal(st.frontmatter.present, false);
  assert.equal(st.flags.line, 3);
});

test('sections inside code fences are ignored', () => {
  const st = parseState('---\na: 1\n---\n```\n## Flags\n- red: IN-001 — x\n```\n## Flags\n- none\n');
  assert.equal(st.flags.line, 8);
  assert.equal(st.flags.none, true);
});

test('sortFlags: red first, then yellow, then by ID', () => {
  const out = sortFlags([
    { color: 'yellow', id: 'IN-010', reason: 'a' }, { color: 'red', id: 'TASK-002', reason: 'b' },
    { color: 'yellow', id: 'IN-004', reason: 'c' }, { color: 'red', id: 'IN-007', reason: 'd' },
  ]);
  assert.deepEqual(out.map((f) => f.id), ['IN-007', 'TASK-002', 'IN-004', 'IN-010']);
});

test('setFlags rewrites only the Flags section', () => {
  const next = setFlags(VALID, [{ color: 'yellow', id: 'TASK-004', reason: 'no log line for 8d' }, { color: 'red', id: 'IN-007', reason: 'unanswered 10d' }]);
  assert.equal(next, VALID.replace('- red: IN-007 — unanswered 9d\n- yellow: IN-004 — unanswered 4d', '- red: IN-007 — unanswered 10d\n- yellow: TASK-004 — no log line for 8d'));
  assert.equal(setFlags(VALID, [...parseState(VALID).flags.entries]), VALID);
  assert.equal(setFlags(VALID, []).includes('## Flags\n- none\n\n## Handoff'), true);
});

test('setFlags appends a missing section', () => {
  const next = setFlags('---\na: 1\n---\n# S\n', [{ color: 'red', id: 'IN-001', reason: 'x' }]);
  assert.equal(next, '---\na: 1\n---\n# S\n\n## Flags\n- red: IN-001 — x\n');
});

test('setHandoff merges changes, keeps canonical order and unknown fields', () => {
  const next = setHandoff(VALID, { agent: 'claude-code/opus-5.5', state: 'mid-edit', next: 'finish the test' });
  const st = parseState(next);
  assert.deepEqual(Object.keys(st.handoff.values), ['agent', 'task', 'state', 'next', 'uncommitted']);
  assert.equal(st.handoff.values.agent, 'claude-code/opus-5.5');
  assert.equal(st.handoff.values.task, 'TASK-004');
  assert.equal(next.split('\n').slice(0, 16).join('\n'), VALID.split('\n').slice(0, 16).join('\n'));
  const withExtra = setHandoff('---\na: 1\n---\n## Handoff\n- zzz: 1\n- agent: a/b\n', { task: 'none' });
  assert.deepEqual(Object.keys(parseState(withExtra).handoff.values), ['agent', 'task', 'zzz']);
  assert.ok(withExtra.endsWith('- zzz: 1\n'));
});

test('setHandoff on an unchanged handoff is the identity', () => {
  assert.equal(setHandoff(VALID, {}), VALID);
});

test('replaceSection keeps blank lines before the next heading', () => {
  const t = '# S\n\n## A\nold\n\n## B\nkeep\n';
  assert.equal(replaceSection(t, 'A', ['new1', 'new2']), '# S\n\n## A\nnew1\nnew2\n\n## B\nkeep\n');
  assert.equal(replaceSection('# S\n## A\nold', 'A', ['x']), '# S\n## A\nx');
});
