import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  parseRecords, serialize, setField, removeField, appendRecord, removeRecord, recordText, locate,
  getField, findRecord, hasAnswer, answerText, criteria, liveMask, emptyDoc,
} from '../../cli/lib/records.mjs';
import { readText } from '../../cli/lib/text.mjs';
import { FIXTURES, fixture, readLf, PROTOCOL_PATH } from './_helpers.mjs';

function walk(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const parse = (rel, name = 'v2-valid') => parseRecords(readLf(fixture(name, ...rel.split('/'))));

const SAMPLE = [
  '# BACKLOG',
  '',
  'Preamble text.',
  '',
  '### TASK-001 — First',
  '- status: open',
  '- epic: EPIC-01',
  '',
  '#### Context',
  'Some prose.',
  '',
  '### TASK-002 — Second | pipe',
  '- status: done',
  '- closed: 2026-12-01',
  '',
].join('\n');

test('round-trips every markdown fixture byte for byte (LF-normalized and raw CRLF/BOM)', () => {
  const files = walk(FIXTURES).filter((p) => p.endsWith('.md'));
  assert.ok(files.length > 200);
  for (const path of files) {
    const { text } = readText(path);
    assert.equal(serialize(parseRecords(text)), text, path);
  }
});

test('round-trips PROTOCOL.md (which contains fenced example records)', () => {
  const text = readLf(PROTOCOL_PATH);
  assert.equal(serialize(parseRecords(text)), text);
});

test('parses records with fields, body, parts and line numbers', () => {
  const doc = parseRecords(SAMPLE);
  assert.equal(doc.preamble, '# BACKLOG\n\nPreamble text.\n');
  assert.deepEqual(doc.errors, []);
  assert.equal(doc.records.length, 2);
  const [a, b] = doc.records;
  assert.equal(a.id, 'TASK-001');
  assert.equal(a.title, 'First');
  assert.equal(a.line, 5);
  assert.equal(a.endLine, 10);
  assert.deepEqual(a.fields, [{ key: 'status', value: 'open', line: 6 }, { key: 'epic', value: 'EPIC-01', line: 7 }]);
  assert.deepEqual(a.values, { status: 'open', epic: 'EPIC-01' });
  assert.equal(a.body, '#### Context\nSome prose.');
  assert.equal(a.bodyLine, 9);
  assert.deepEqual(a.parts, { Context: { text: 'Some prose.', line: 9 } });
  assert.equal(b.title, 'Second | pipe');
  assert.equal(b.endLine, 14);
  assert.equal(b.body, '');
  assert.equal(b.bodyLine, null);
  assert.deepEqual(b.parts, {});
});

test('the heading needs an em dash; a hyphen is a malformed-record error and the block is dropped', () => {
  const doc = parse('proma/BACKLOG.md', 'v2-invalid/malformed-record');
  assert.equal(doc.errors.length, 1);
  assert.deepEqual(doc.errors[0], {
    rule: 'malformed-record', line: 48, message: 'bad heading: ### TASK-008 - Publish the station status page',
  });
  assert.equal(findRecord(doc, 'TASK-008'), undefined);
  assert.equal(doc.records.length, 5);
});

test('duplicate keys keep both fields and report the later line', () => {
  const doc = parse('proma/BACKLOG.md', 'v2-invalid/duplicate-key');
  assert.deepEqual(doc.errors, [{ rule: 'duplicate-key', line: 35, message: 'dup key priority' }]);
  const rec = findRecord(doc, 'TASK-006');
  assert.equal(rec.fields.filter((f) => f.key === 'priority').length, 2);
  assert.equal(getField(rec, 'priority'), 'low');
});

test('bad field lines in the field block are reported and skipped', () => {
  const doc = parseRecords('### TASK-001 — x\n- status: open\n- Bad Key: 1\n- note:\n- ok: yes\n\nprose\n');
  assert.deepEqual(doc.errors.map((e) => [e.rule, e.line]), [['malformed-record', 3], ['malformed-record', 4]]);
  assert.deepEqual(doc.records[0].fields.map((f) => f.key), ['status', 'ok']);
  assert.equal(doc.records[0].body, 'prose');
});

test('## headings become sections and end record bodies', () => {
  const doc = parse('proma/BACKLOG.md', 'v2-invalid/status-section');
  assert.deepEqual(doc.sections, [{ title: 'Completed', line: 57, endLine: 57 }]);
  const last = doc.records[doc.records.length - 1];
  assert.equal(last.id, 'TASK-008');
  assert.ok(last.endLine < 57);
  const un = parse('proma/BACKLOG.md', 'v2-invalid/unmigrated-content');
  assert.equal(un.sections[0].title, 'Unmigrated');
  assert.equal(un.sections[0].line, 57);
  assert.equal(un.sections[0].endLine, 58);
});

test('fenced code blocks and HTML comments never produce records, fields or parts', () => {
  const text = [
    '# T', '', '```markdown', '### TASK-001 — fake', '- status: open', '```', '',
    '<!--', '### TASK-002 — hidden', '-->', '',
    '~~~~', '### TASK-003 — tilde', '~~~', '### TASK-004 — still fenced', '~~~~', '',
    '### TASK-005 — real', '- status: open', '', '#### Notes', '```', '#### Not a part', '```', '<!-- #### Hidden -->', '',
  ].join('\n');
  const doc = parseRecords(text);
  assert.deepEqual(doc.records.map((r) => r.id), ['TASK-005']);
  assert.deepEqual(Object.keys(doc.records[0].parts), ['Notes']);
  assert.deepEqual(doc.errors, []);
  assert.equal(serialize(doc), text);
});

test('liveMask handles inline comments and unterminated fences', () => {
  const mask = liveMask(['a <!-- x -->', 'b <!-- open', 'hidden', 'end --> c', 'live', '```', 'fenced']);
  assert.deepEqual(mask, [true, true, false, false, true, false, false]);
});

test('a non-heading ### line (wrong shape) is malformed even for ####-looking text', () => {
  const doc = parseRecords('### nothing here\n#### Part\n');
  assert.equal(doc.records.length, 0);
  assert.equal(doc.errors[0].rule, 'malformed-record');
});

test('hasAnswer follows section 10', () => {
  const inbox = parse('proma/INBOX.md');
  const byId = Object.fromEntries(inbox.records.map((r) => [r.id, r]));
  assert.equal(hasAnswer(byId['IN-003']), true);
  assert.equal(answerText(byId['IN-003']), 'Cap at 5 minutes, and document it in the failure-modes page.');
  assert.equal(hasAnswer(byId['IN-004']), false);
  assert.equal(hasAnswer(byId['IN-006']), true);
  const missing = parse('proma/INBOX.md', 'v2-invalid/answered-without-answer');
  assert.equal(hasAnswer(findRecord(missing, 'IN-003')), false);
  const noPlaceholder = parseRecords('### IN-009 — q\n- status: open\n\n#### Answer\nYes please.\n');
  assert.equal(hasAnswer(noPlaceholder.records[0]), true);
  const onlyComments = parseRecords(`### IN-009 — q\n- status: open\n\n#### Answer\n<!-- answer below this line -->\n<!-- Human fills in here -->\n\n<!--\nmulti\n-->\n`);
  assert.equal(hasAnswer(onlyComments.records[0]), false);
  const noAnswerPart = parseRecords('### IN-009 — q\n- status: open\n');
  assert.equal(hasAnswer(noAnswerPart.records[0]), false);
});

test('criteria counts exit-criteria checkboxes', () => {
  const roadmap = parse('proma/ROADMAP.md');
  assert.deepEqual(criteria(findRecord(roadmap, 'EPIC-02')), { checked: 1, total: 3 });
  assert.deepEqual(criteria(findRecord(roadmap, 'EPIC-03')), { checked: 2, total: 2 });
  assert.deepEqual(criteria(parseRecords('### EPIC-09 — x\n- status: open\n').records[0]), { checked: 0, total: 0 });
});

test('setField replaces a field in place and changes only that line', () => {
  const doc = parseRecords(SAMPLE);
  const next = setField(doc, 'TASK-001', 'status', 'in_progress');
  assert.equal(serialize(next), SAMPLE.replace('- status: open', '- status: in_progress'));
  assert.equal(doc.lines.join('\n'), SAMPLE, 'input untouched');
  assert.notEqual(next, doc);
  assert.equal(setField(doc, 'TASK-001', 'status', 'open'), doc);
});

test('setField appends a new field at the end of the field block', () => {
  const doc = parseRecords(SAMPLE);
  const next = setField(doc, 'TASK-001', 'flag', 'yellow');
  assert.equal(serialize(next), SAMPLE.replace('- epic: EPIC-01\n', '- epic: EPIC-01\n- flag: yellow\n'));
  const bare = parseRecords('### TASK-001 — x\nprose right away\n');
  assert.equal(serialize(setField(bare, 'TASK-001', 'status', 'open')), '### TASK-001 — x\n- status: open\n\nprose right away\n');
  const empty = parseRecords('### TASK-001 — x\n');
  assert.equal(serialize(setField(empty, 'TASK-001', 'status', 'open')), '### TASK-001 — x\n- status: open\n');
});

test('setField only touches the target record in a real fixture', () => {
  const text = readLf(fixture('v2-valid', 'proma', 'BACKLOG.md'));
  const doc = parseRecords(text);
  const next = setField(doc, 'TASK-006', 'flag', 'yellow');
  const a = text.split('\n');
  const b = serialize(next).split('\n');
  assert.equal(b.length, a.length + 1);
  const added = b.filter((l, i) => l !== a[i]);
  assert.ok(added.length >= 1);
  assert.ok(serialize(next).includes('- flag: yellow'));
  assert.equal(findRecord(next, 'TASK-006').values.flag, 'yellow');
});

test('setField validates key and value and the target', () => {
  const doc = parseRecords(SAMPLE);
  assert.throws(() => setField(doc, 'TASK-001', 'Bad', 'x'), (e) => e.code === 'E_FIELD_KEY');
  assert.throws(() => setField(doc, 'TASK-001', 'k', ''), (e) => e.code === 'E_FIELD_VALUE');
  assert.throws(() => setField(doc, 'TASK-001', 'k', 'a\nb'), (e) => e.code === 'E_FIELD_VALUE');
  assert.throws(() => setField(doc, 'TASK-001', 'k', ' pad'), (e) => e.code === 'E_FIELD_VALUE');
  assert.throws(() => setField(doc, 'TASK-999', 'k', 'x'), (e) => e.code === 'E_NO_RECORD');
  assert.equal(setField(doc, 'TASK-001', 'tick_count', 5).records[0].values.tick_count, '5');
});

test('duplicate ids need a record object', () => {
  const doc = parse('proma/BACKLOG.md', 'v2-invalid/duplicate-id');
  assert.throws(() => setField(doc, 'TASK-008', 'flag', 'red'), (e) => e.code === 'E_DUPLICATE_ID');
  const second = doc.records.filter((r) => r.id === 'TASK-008')[1];
  const next = setField(doc, second, 'flag', 'red');
  assert.equal(next.records.filter((r) => r.id === 'TASK-008')[1].values.flag, 'red');
  assert.equal(locate(doc, second), second);
  assert.throws(() => locate(doc, { id: 'TASK-008', line: 1 }), (e) => e.code === 'E_NO_RECORD');
});

test('removeField removes every occurrence, or returns the same doc', () => {
  const doc = parse('proma/BACKLOG.md', 'v2-invalid/duplicate-key');
  const next = removeField(doc, 'TASK-006', 'priority');
  assert.equal(findRecord(next, 'TASK-006').fields.some((f) => f.key === 'priority'), false);
  assert.deepEqual(next.errors, []);
  assert.equal(removeField(doc, 'TASK-006', 'nonexistent'), doc);
});

test('appendRecord adds after the last record, before a trailing ## section', () => {
  const doc = parseRecords(SAMPLE);
  const rec = '### TASK-003 — Third\n- status: open\n';
  const next = appendRecord(doc, rec);
  assert.equal(serialize(next), `${SAMPLE.replace(/\n$/, '')}\n\n### TASK-003 — Third\n- status: open\n`);
  assert.deepEqual(next.records.map((r) => r.id), ['TASK-001', 'TASK-002', 'TASK-003']);

  const un = parse('proma/BACKLOG.md', 'v2-invalid/unmigrated-content');
  const out = appendRecord(un, '### TASK-009 — New\n- status: open');
  const lines = serialize(out).split('\n');
  assert.ok(lines.indexOf('### TASK-009 — New') < lines.indexOf('## Unmigrated'));
  assert.equal(out.sections[0].title, 'Unmigrated');
  assert.deepEqual(out.errors, []);
});

test('appendRecord into an empty or record-less doc', () => {
  const rec = '### EPIC-01 — Setup\n- status: open\n';
  assert.equal(serialize(appendRecord(emptyDoc(), rec)), rec);
  assert.equal(serialize(appendRecord(parseRecords('# ROADMAP\n\nintro\n'), rec)), `# ROADMAP\n\nintro\n\n${rec}`);
});

test('appendRecord rejects malformed input and duplicate ids', () => {
  const doc = parseRecords(SAMPLE);
  assert.throws(() => appendRecord(doc, 'not a record'), (e) => e.code === 'E_BAD_RECORD');
  assert.throws(() => appendRecord(doc, '### A-1 - bad\n'), (e) => e.code === 'E_BAD_RECORD');
  assert.throws(() => appendRecord(doc, '### TASK-001 — a\n\n### TASK-009 — b\n'), (e) => e.code === 'E_BAD_RECORD');
  assert.throws(() => appendRecord(doc, '### TASK-001 — again\n- status: open\n'), (e) => e.code === 'E_DUPLICATE_ID');
});

test('removeRecord removes a middle record with its trailing blank line', () => {
  const doc = parseRecords(SAMPLE);
  const next = removeRecord(doc, 'TASK-001');
  assert.equal(serialize(next), '# BACKLOG\n\nPreamble text.\n\n### TASK-002 — Second | pipe\n- status: done\n- closed: 2026-12-01\n');
});

test('removeRecord of the last record leaves a single trailing newline', () => {
  const doc = parseRecords(SAMPLE);
  const next = removeRecord(doc, 'TASK-002');
  assert.equal(serialize(next), '# BACKLOG\n\nPreamble text.\n\n### TASK-001 — First\n- status: open\n- epic: EPIC-01\n\n#### Context\nSome prose.\n');
  assert.equal(serialize(removeRecord(next, 'TASK-001')), '# BACKLOG\n\nPreamble text.\n');
});

test('append then remove restores the original bytes', () => {
  const text = readLf(fixture('v2-valid', 'proma', 'BACKLOG.md'));
  const doc = parseRecords(text);
  const added = appendRecord(doc, '### TASK-009 — Scratch\n- status: open\n');
  assert.equal(serialize(removeRecord(added, 'TASK-009')), text);
});

test('removeRecord keeps following sections and records', () => {
  const un = parse('proma/BACKLOG.md', 'v2-invalid/unmigrated-content');
  const next = removeRecord(un, 'TASK-008');
  assert.equal(next.sections[0].title, 'Unmigrated');
  assert.equal(findRecord(next, 'TASK-008'), undefined);
  assert.throws(() => removeRecord(next, 'TASK-008'), (e) => e.code === 'E_NO_RECORD');
});

test('recordText returns the verbatim record without trailing blank lines', () => {
  const doc = parseRecords(SAMPLE);
  assert.equal(recordText(doc, 'TASK-001'), '### TASK-001 — First\n- status: open\n- epic: EPIC-01\n\n#### Context\nSome prose.');
  assert.deepEqual(parseRecords(recordText(doc, 'TASK-002')).records.length, 1);
});

test('the v1 fixtures (CRLF, BOM, other grammar) parse without throwing', () => {
  const doc = parseRecords(readText(fixture('v1-drifty', 'proma', 'INBOX.md')).text);
  assert.ok(doc.lines.length > 100);
});
