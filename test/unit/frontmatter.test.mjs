import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFrontmatter, updateFrontmatter, serializeFrontmatter } from '../../cli/lib/frontmatter.mjs';
import { fixture, readLf } from './_helpers.mjs';

const GOOD = '---\nprotocol: 2.0\nproject: Lighthouse\nnote: a: b c\n---\n# STATE\n\nbody\n';

test('parses scalar frontmatter with line numbers', () => {
  const fm = parseFrontmatter(GOOD);
  assert.equal(fm.present, true);
  assert.equal(fm.closed, true);
  assert.deepEqual(fm.errors, []);
  assert.deepEqual(fm.entries, [
    { key: 'protocol', value: '2.0', line: 2 },
    { key: 'project', value: 'Lighthouse', line: 3 },
    { key: 'note', value: 'a: b c', line: 4 },
  ]);
  assert.deepEqual(fm.values, { protocol: '2.0', project: 'Lighthouse', note: 'a: b c' });
  assert.equal(fm.startLine, 1);
  assert.equal(fm.endLine, 5);
  assert.equal(fm.bodyStartLine, 6);
  assert.equal(fm.body, '# STATE\n\nbody\n');
});

test('parses the real v2-valid STATE.md', () => {
  const fm = parseFrontmatter(readLf(fixture('v2-valid', 'proma', 'STATE.md')));
  assert.deepEqual(fm.errors, []);
  assert.equal(fm.values.tick_count, '14');
  assert.equal(fm.values.last_agent, 'codex/gpt-5.5');
  assert.equal(fm.endLine, 10);
  assert.ok(fm.body.startsWith('# STATE — Lighthouse'));
});

test('absent frontmatter is reported at line 1 and the whole text is the body', () => {
  const fm = parseFrontmatter('# STATE\n');
  assert.equal(fm.present, false);
  assert.equal(fm.closed, false);
  assert.deepEqual(fm.entries, []);
  assert.deepEqual(fm.errors, [{ rule: 'malformed-frontmatter', line: 1, message: 'no frontmatter' }]);
  assert.equal(fm.body, '# STATE\n');
  assert.equal(parseFrontmatter('').present, false);
});

test('unclosed frontmatter reports one error at line 1 and keeps the leading entries', () => {
  const fm = parseFrontmatter('---\nprotocol: 2.0\nproject: X\n# STATE — X\n');
  assert.equal(fm.present, true);
  assert.equal(fm.closed, false);
  assert.equal(fm.endLine, null);
  assert.deepEqual(fm.errors, [{ rule: 'malformed-frontmatter', line: 1, message: 'frontmatter not closed' }]);
  assert.deepEqual(fm.entries.map((e) => e.key), ['protocol', 'project']);
});

test('the v2-invalid/malformed-frontmatter fixture reports exactly one error at line 1', () => {
  const fm = parseFrontmatter(readLf(fixture('v2-invalid', 'malformed-frontmatter', 'proma', 'STATE.md')));
  assert.equal(fm.errors.length, 1);
  assert.equal(fm.errors[0].rule, 'malformed-frontmatter');
  assert.equal(fm.errors[0].line, 1);
});

test('non-scalar lines are malformed-frontmatter errors with line numbers', () => {
  const fm = parseFrontmatter('---\ntags:\n  - a\n- b\nOK: x\nempty:   \nfine: 1\n---\n');
  const lines = fm.errors.map((e) => [e.rule, e.line]);
  assert.deepEqual(lines, [
    ['malformed-frontmatter', 2],
    ['malformed-frontmatter', 3],
    ['malformed-frontmatter', 4],
    ['malformed-frontmatter', 5],
    ['malformed-frontmatter', 6],
  ]);
  assert.deepEqual(fm.entries.map((e) => e.key), ['fine']);
});

test('blank lines inside frontmatter are tolerated', () => {
  const fm = parseFrontmatter('---\na: 1\n\nb: 2\n---\n');
  assert.deepEqual(fm.errors, []);
  assert.deepEqual(fm.entries.map((e) => e.key), ['a', 'b']);
});

test('duplicate keys are reported; the first occurrence wins in values', () => {
  const fm = parseFrontmatter('---\na: 1\nb: 2\na: 3\n---\n');
  assert.deepEqual(fm.errors, [{ rule: 'duplicate-key', line: 4, message: 'dup key a (first at line 2)' }]);
  assert.equal(fm.entries.length, 3);
  assert.equal(fm.values.a, '1');
});

test('closing fence tolerates trailing whitespace', () => {
  assert.equal(parseFrontmatter('---\na: 1\n---  \nbody').closed, true);
});

test('updateFrontmatter edits only the touched lines and keeps order', () => {
  const out = updateFrontmatter(GOOD, { tick_count: 15, project: 'Lighthouse' });
  assert.equal(out, '---\nprotocol: 2.0\nproject: Lighthouse\nnote: a: b c\ntick_count: 15\n---\n# STATE\n\nbody\n');
  const edited = updateFrontmatter(GOOD, { project: 'Other' });
  assert.equal(edited, GOOD.replace('project: Lighthouse', 'project: Other'));
});

test('updateFrontmatter removes keys with null and appends new keys in order', () => {
  const out = updateFrontmatter(GOOD, { note: null, z: 'last', y: 'also' });
  assert.equal(out, '---\nprotocol: 2.0\nproject: Lighthouse\nz: last\ny: also\n---\n# STATE\n\nbody\n');
  assert.equal(updateFrontmatter(GOOD, { missing: null }), GOOD);
  const dup = '---\na: 1\nb: 2\na: 3\n---\n';
  assert.equal(updateFrontmatter(dup, { a: null }), '---\nb: 2\n---\n');
});

test('updateFrontmatter is pure and never mutates its input', () => {
  const before = String(GOOD);
  updateFrontmatter(GOOD, { project: 'Other' });
  assert.equal(GOOD, before);
});

test('updateFrontmatter validates keys, values and the frontmatter itself', () => {
  assert.throws(() => updateFrontmatter(GOOD, { 'Bad Key': 'x' }), (e) => e.code === 'E_FRONTMATTER_KEY');
  assert.throws(() => updateFrontmatter(GOOD, { a: 'x\ny' }), (e) => e.code === 'E_FRONTMATTER_VALUE');
  assert.throws(() => updateFrontmatter(GOOD, { a: '' }), (e) => e.code === 'E_FRONTMATTER_VALUE');
  assert.throws(() => updateFrontmatter('# no fm\n', { a: '1' }), (e) => e.code === 'E_FRONTMATTER');
  assert.throws(() => updateFrontmatter('---\na: 1\n', { a: '2' }), (e) => e.code === 'E_FRONTMATTER');
});

test('serializeFrontmatter builds a new block', () => {
  assert.equal(serializeFrontmatter([{ key: 'a', value: '1' }, { key: 'b', value: 'two words' }]), '---\na: 1\nb: two words\n---\n');
  assert.throws(() => serializeFrontmatter([{ key: 'A', value: '1' }]), (e) => e.code === 'E_FRONTMATTER_KEY');
});
