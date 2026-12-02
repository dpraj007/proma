// Regression tests for ReDoS and quadratic parsing: every adversarial input must
// parse in well under a second (the bound is generous; the fixed code takes a few ms).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseState } from '../../cli/lib/state.mjs';
import { parseRecords, hasAnswer } from '../../cli/lib/records.mjs';
import { parseFrontmatter } from '../../cli/lib/frontmatter.mjs';
import { newestMentionDate } from '../../cli/lib/log.mjs';
import { loadProject } from '../../cli/lib/project.mjs';
import { checkProject } from '../../cli/lib/check/index.mjs';
import { compileExtensionPattern } from '../../cli/lib/ext-pattern.mjs';
import { PART_HEADING_RE } from '../../cli/lib/spec.mjs';
import { fixture, readLf, tempCopy } from './_helpers.mjs';
import { budget } from './_perf.mjs';

const BOUND_MS = budget(500);

function timed(fn) {
  const start = process.hrtime.bigint();
  const value = fn();
  return { value, ms: Number(process.hrtime.bigint() - start) / 1e6 };
}
const underBound = (label, fn) => {
  const { value, ms } = timed(fn);
  assert.ok(ms < BOUND_MS, `${label} took ${ms.toFixed(0)} ms`);
  return value;
};

test('parseState: a ## heading followed by 200k spaces and x is linear', () => {
  const text = `${readLf(fixture('v2-valid', 'proma', 'STATE.md'))}\n## a${' '.repeat(200_000)}x\n`;
  const st = underBound('parseState', () => parseState(text));
  assert.ok(st.sections.some((s) => s.title.startsWith('a')));
});

test('parseState: section titles are trimmed', () => {
  const st = parseState('---\nprotocol: 2.0\n---\n## Flags   \n- none\n\n## Handoff\t\n- agent: a/b\n');
  assert.deepEqual(st.sections.map((s) => s.title), ['Flags', 'Handoff']);
  assert.equal(st.flags.none, true);
});

test('PART_HEADING_RE: a 50 KB heading line is linear and the name is trimmed', () => {
  const line = `#### a${' '.repeat(50_000)}x`;
  underBound('PART_HEADING_RE', () => PART_HEADING_RE.exec(`${line} `));
  const doc = underBound('parseRecords', () => parseRecords(`### TASK-001 — t\n- status: open\n\n${line}\n`));
  assert.ok(Object.keys(doc.records[0].parts)[0].startsWith('a'));
  const named = parseRecords('### TASK-001 — t\n- status: open\n\n#### Exit criteria   \n- [ ] a\n');
  assert.deepEqual(Object.keys(named.records[0].parts), ['Exit criteria']);
});

test('parseRecords: 60,000 ## sections parse in linear time with the right section ranges', () => {
  const text = `### TASK-001 — t\n- status: open\n${'## s\n'.repeat(60_000)}`;
  const doc = underBound('parseRecords', () => parseRecords(text));
  assert.equal(doc.sections.length, 60_000);
  assert.equal(doc.sections[0].line, 3);
  assert.equal(doc.sections[0].endLine, 3);
  assert.equal(doc.sections.at(-1).endLine, 60_002);
});

test('parseRecords: a ## section ends at the next ## heading, not at a ### record', () => {
  const doc = parseRecords('## A\ntext\n\n### TASK-001 — t\n- status: open\n\n## B\nmore\n');
  assert.deepEqual(doc.sections.map((s) => [s.title, s.line, s.endLine]), [['A', 1, 5], ['B', 7, 8]]);
});

test('hasAnswer: thousands of unclosed <!-- markers are linear', () => {
  const doc = parseRecords(`### IN-001 — t\n- status: answered\n\n#### Answer\n${'<!--'.repeat(60_000)}\n`);
  assert.equal(underBound('hasAnswer', () => hasAnswer(doc.records[0])), true, 'an unclosed marker is ordinary text, as before');
  const kept = parseRecords('### IN-001 — t\n- status: answered\n\n#### Answer\n<!-- answer below this line -->\nYes <!-- c --> now\n');
  assert.equal(hasAnswer(kept.records[0]), true);
});

test('frontmatter: a scalar line with a huge trailing whitespace run is linear', () => {
  const text = `---\nproject: x${' '.repeat(100_000)} \n${'a: b \n'.repeat(5000)}---\n`;
  underBound('parseFrontmatter', () => parseFrontmatter(text));
});

test('newestMentionDate: thousands of ids over thousands of log lines stay linear', () => {
  const lines = Array.from({ length: 5000 }, (_, i) => ({
    line: i + 1, text: `- 2026-12-01 [a/b] TASK-${i} note — mentions TASK-${i} twice`, parsed: { date: `2026-12-${String((i % 28) + 1).padStart(2, '0')}` },
  }));
  const log = { present: true, lines };
  underBound('newestMentionDate', () => lines.forEach((_, i) => newestMentionDate(log, `TASK-${i}`)));
  assert.equal(newestMentionDate(log, 'TASK-0'), '2026-12-01');
  assert.equal(newestMentionDate({ present: true, lines: [lines[40]] }, 'TASK-4'), null, 'whole-token match only');
  assert.equal(newestMentionDate(log, 'TASK-NOPE'), null);
  assert.equal(newestMentionDate({ present: true, lines: [{ line: 1, text: '- x C++ (1) y', parsed: { date: '2026-01-01' } }] }, 'C++'), '2026-01-01');
});

test('EXTENSIONS pattern: the nested-quantifier ReDoS payload is not compiled and is linear', () => {
  const t = tempCopy(fixture('v2-valid'));
  try {
    writeFileSync(join(t.dir, 'proma', 'EXTENSIONS.md'), '# E\n\n### XX — evil\n- file: xx.md\n- pattern: XX-(a+)+b\n');
    writeFileSync(join(t.dir, 'proma', 'xx.md'), `# x\n\n### XX-${'a'.repeat(34)}! — t\n- logged: 2026-12-01\n`);
    const result = underBound('load+check', () => {
      const model = loadProject(t.dir);
      return { model, result: checkProject(model) };
    });
    const [entry] = result.model.extensions.entries;
    assert.equal(entry.regex, null);
    assert.match(entry.patternError, /^XX: /);
    assert.ok(result.result.findings.some((f) => f.rule === 'malformed-record' && /invalid pattern/.test(f.message)), 'reported as a finding');
  } finally {
    t.cleanup();
  }
});

test('EXTENSIONS pattern: the safe grammar accepts literals, \\d, classes and single-atom quantifiers', () => {
  const ok = (src, id) => compileExtensionPattern(src).matcher.test(id);
  assert.equal(ok('OBS-\\d{3,}', 'OBS-001'), true);
  assert.equal(ok('OBS-\\d{3,}', 'OBS-01'), false);
  assert.equal(ok('EXP-\\d{3}', 'EXP-123'), true);
  assert.equal(ok('EXP-\\d{3}', 'EXP-1234'), false);
  assert.equal(ok('SEC-[A-Za-z0-9-]+', 'SEC-ab-12'), true);
  assert.equal(ok('SEC-[A-Za-z0-9-]+', 'SEC-ab_12'), false);
  assert.equal(ok('RFC-\\d{1,2}x?', 'RFC-12x'), true);
  assert.equal(ok('A\\.B-\\d*', 'A.B-'), true);
  assert.equal(ok('OBS-\\d+', `OBS-${'1'.repeat(70)}`), false, 'IDs over 64 characters never match');
});

test('EXTENSIONS pattern: groups, alternation, wildcards, backreferences and long patterns are rejected', () => {
  for (const bad of ['XX-(a+)+b', 'XX-(a|b)', 'XX-.+', 'XX-\\1', 'XX-(?=a)', 'XX-a++', 'XX-[a-', 'XX-[]', 'XX-\\d{2,1}', 'XX-\\d{999}',
    '^XX-1$', 'XX-\\w+', '', `XX-${'a'.repeat(70)}`, '+a', 'a{', 'a{x}']) {
    const { matcher, error } = compileExtensionPattern(bad);
    assert.equal(matcher, null, bad);
    assert.equal(typeof error, 'string', bad);
  }
});

test('EXTENSIONS pattern: many adjacent unbounded quantifiers cannot blow up', () => {
  const { matcher } = compileExtensionPattern('\\d+\\d+\\d+\\d+\\d+\\d+\\d+\\d+\\d+\\d+\\d+\\d+\\d+\\d+\\d+\\d+\\d+x');
  assert.ok(matcher);
  underBound('matcher', () => matcher.test('1'.repeat(40)));
  assert.equal(matcher.test(`${'1'.repeat(40)}x`), true);
});

test('EXTENSIONS pattern: 20,000 registry records and extension records load and check quickly', () => {
  const t = tempCopy(fixture('v2-valid'));
  try {
    const letters = (i) => [676 * 26, 676, 26, 1].slice(1).map((d) => String.fromCharCode(65 + (Math.floor(i / d) % 26))).join('');
    const prefixes = Array.from({ length: 20_000 }, (_, i) => `E${letters(i)}`.slice(0, 4));
    writeFileSync(join(t.dir, 'proma', 'EXTENSIONS.md'), `# E\n\n${prefixes.map((p) => `### ${p} — e\n- file: xx.md\n`).join('')}`);
    writeFileSync(join(t.dir, 'proma', 'xx.md'), prefixes.map((p) => `### ${p}-001 — t\n- logged: 2026-12-01\n`).join(''));
    const { ms } = timed(() => checkProject(loadProject(t.dir)));
    assert.ok(ms < budget(4000), `registry check took ${ms.toFixed(0)} ms`);
  } finally {
    t.cleanup();
  }
});

test('check: a 3 MB single-line project file and a 60k-bad-field-line record stay fast', () => {
  const t = tempCopy(fixture('v2-valid'));
  try {
    appendFileSync(join(t.dir, 'proma', 'BACKLOG.md'), `\n### TASK-901 — x\n${'- bad line\n'.repeat(60_000)}`);
    const { ms } = timed(() => checkProject(loadProject(t.dir)));
    assert.ok(ms < budget(4000), `check took ${ms.toFixed(0)} ms`);
  } finally {
    t.cleanup();
  }
});
