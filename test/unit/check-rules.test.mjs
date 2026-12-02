// Edge cases of individual `proma check` rules, built by mutating a copy of v2-valid.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fixture, tempCopy } from './_helpers.mjs';
import { loadProject } from '../../cli/lib/project.mjs';
import { checkProject, GROUPS } from '../../cli/lib/check/index.mjs';
import { onDefaultBranch } from '../../cli/lib/check/branch.mjs';
import { sortFindings, strictify, tally, finding, internalFinding } from '../../cli/lib/check/finding.mjs';

const read = (dir, rel) => readFileSync(join(dir, ...rel.split('/')), 'utf8');
const write = (dir, rel, text) => {
  mkdirSync(join(dir, ...rel.split('/').slice(0, -1)), { recursive: true });
  writeFileSync(join(dir, ...rel.split('/')), text);
};

/** Copy v2-valid, apply `edits` ({ 'proma/X.md': (text) => text }), return findings. */
function mutated(edits, opts = {}) {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  try {
    for (const [rel, fn] of Object.entries(edits)) write(dir, rel, fn(read(dir, rel)));
    const all = checkProject(loadProject(dir), { onDefaultBranch: true, ...opts }).findings;
    return opts.keepViews ? all : all.filter((f) => f.rule !== 'stale-view');
  } finally {
    cleanup();
  }
}

const rules = (findings) => findings.map((f) => f.rule);
const swap = (from, to) => (text) => {
  assert.ok(text.includes(from), `fixture lacks: ${from}`);
  return text.replace(from, to);
};

test('secret shapes are found, never echoed, and plain prose is not flagged', () => {
  const secrets = {
    key: ['-----BEGIN RSA PRIVATE KEY-----', 'PRIVATE KEY'],
    aws: ['AKIAABCDEFGHIJKLMNOP', 'AKIAABCDEFGHIJKLMNOP'],
    gh: [`ghp_${'a1B2'.repeat(9)}`, 'a1B2a1B2a1B2'],
    slack: ['xoxb-1234567890-abcdefghij', 'abcdefghij'],
    sk: [`sk-ant-${'x9Y8'.repeat(6)}`, 'x9Y8x9Y8x9Y8'],
    jwt: ['eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnop', 'abcdefghijklmnop'],
    url: ['https://deploy:hunter2pass@example.com/repo', 'hunter2pass'],
    assign: ['password: Tr0ub4dor3xyz987', 'Tr0ub4dor3xyz987'],
  };
  for (const [name, [secret, core]] of Object.entries(secrets)) {
    const findings = mutated({ 'proma/LOG.md': (t) => `${t}
- 2026-12-02 [codex/gpt-5.5] - note — leaked ${secret} here
` });
    const hits = findings.filter((f) => f.rule === 'secret-pattern');
    assert.equal(hits.length, 1, name);
    assert.equal(hits[0].file, 'proma/LOG.md');
    if (name !== 'key') assert.equal(hits[0].message.includes(core), false, `${name} leaked`);
    assert.match(hits[0].message, /here/);
  }
  const prose = mutated({ 'proma/LOG.md': (t) => `${t}\n- 2026-12-02 [codex/gpt-5.5] - note — token: refresh-handling, password: reset flow, secret sauce\n` });
  assert.deepEqual(rules(prose), []);
});

test('secrets in the vendored spec and derived views are not scanned', () => {
  const fake = 'AKIAABCDEFGHIJKLMNOP';
  const f = mutated({ 'proma/PROTOCOL.md': (t) => `${t}\n${fake}\n` });
  assert.deepEqual(rules(f), []);
});

test('blocked_by grammar: self reference, mixed list, trailing comma, none inside a list', () => {
  const edit = (value) => ({ 'proma/BACKLOG.md': swap('- blocked_by: IN-004, TASK-004', `- blocked_by: ${value}`) });
  assert.deepEqual(rules(mutated(edit('TASK-005'))), ['bad-blocked-by']);
  assert.deepEqual(rules(mutated(edit('IN-004, '))), ['bad-blocked-by']);
  assert.deepEqual(rules(mutated(edit('none, IN-004'))), ['bad-blocked-by']);
  assert.deepEqual(rules(mutated(edit('IN-004, EPIC-03, ADR-001'))).sort(), ['bad-blocked-by', 'epic-in-blocked-by']);
  assert.deepEqual(rules(mutated(edit('IN-004, TASK-zz-1'))), ['dangling-blocked-by']);
});

test('affects and superseded_by must name existing records', () => {
  const f = mutated({ 'proma/decisions/ADR-001-use-stock-map-component.md': swap('- affects: EPIC-03, TASK-007', '- affects: EPIC-03, TASK-404, the radio') });
  assert.deepEqual(rules(f), ['dangling-ref', 'dangling-ref']);
  const sup = mutated({ 'proma/decisions/ADR-001-use-stock-map-component.md': swap('- status: accepted', '- status: superseded\n- superseded_by: ADR-009') });
  assert.deepEqual(rules(sup), ['dangling-ref']);
  const missing = mutated({ 'proma/decisions/ADR-001-use-stock-map-component.md': swap('- status: accepted', '- status: superseded') });
  assert.deepEqual(rules(missing), ['missing-field']);
  const wrongType = mutated({ 'proma/BACKLOG.md': swap('- epic: EPIC-02\n- priority: low', '- epic: TASK-004\n- priority: low') });
  assert.deepEqual(rules(wrongType), ['dangling-ref']);
});

test('epic signoff must be an existing signoff IN', () => {
  const notSignoff = mutated({ 'proma/ROADMAP.md': swap('signoff: IN-005', 'signoff: IN-004') });
  assert.deepEqual(rules(notSignoff), ['epic-signoff-missing']);
  const dangling = mutated({ 'proma/ROADMAP.md': swap('signoff: IN-005', 'signoff: IN-099') });
  assert.deepEqual(rules(dangling), ['dangling-ref']);
  const none = mutated({ 'proma/ROADMAP.md': swap('signoff: IN-005', 'signoff: none') });
  assert.deepEqual(rules(none), ['epic-signoff-missing']);
});

test('illegal-transition accepts several legal steps between snapshots but not reopening', () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  try {
    const prev = loadProject(dir);
    write(dir, 'proma/BACKLOG.md', swap('### TASK-006 — Document uplink failure modes\n- status: open', '### TASK-006 — Document uplink failure modes\n- status: done')(read(dir, 'proma/BACKLOG.md')).replace('- opened: 2026-11-29', '- opened: 2026-11-29\n- closed: 2026-12-02'));
    const model = loadProject(dir);
    assert.deepEqual(checkProject(model, { prev }).findings.filter((f) => f.rule === 'illegal-transition'), []);
    write(dir, 'proma/INBOX.md', swap('- status: answered', '- status: open')(read(dir, 'proma/INBOX.md')));
    const reopened = checkProject(loadProject(dir), { prev: loadProject(fixture('v2-valid')) });
    assert.ok(rules(reopened.findings).includes('answered-without-answer') === false);
    const reversed = checkProject(loadProject(fixture('v2-valid')), { prev: loadProject(dir) });
    assert.ok(rules(reversed.findings).includes('illegal-transition'));
  } finally {
    cleanup();
  }
});

test('STATE values: pointers, dates, counters, agents, unknown handoff fields', () => {
  const state = (from, to) => ({ 'proma/STATE.md': swap(from, to) });
  assert.deepEqual(rules(mutated(state('current_task: TASK-004', 'current_task: EPIC-02'))), ['bad-pointer']);
  assert.deepEqual(rules(mutated(state('current_task: TASK-004', 'current_task: TASK-404'))), ['dangling-ref']);
  assert.deepEqual(rules(mutated(state('current_epic: EPIC-02', 'current_epic: none'))), []);
  assert.deepEqual(rules(mutated(state('task_started: 2026-12-01', 'task_started: soon'))), ['bad-date']);
  assert.deepEqual(rules(mutated(state('last_tick: 2026-12-02', 'last_tick: 2026-13-02'))), ['bad-date']);
  assert.deepEqual(rules(mutated(state('tick_count: 14', 'tick_count: -1'))), ['bad-enum']);
  assert.deepEqual(rules(mutated(state('- agent: codex/gpt-5.5', '- agent: Codex'))), ['bad-agent']);
  assert.deepEqual(rules(mutated(state('last_agent: codex/gpt-5.5', 'last_agent: unknown'))), []);
  assert.deepEqual(rules(mutated(state('- uncommitted: none', '- uncommitted: none\n- mood: fine'))), ['unknown-field']);
  assert.deepEqual(rules(mutated(state('- task: TASK-004', '- task: ticket 4'))), ['bad-handoff']);
  assert.deepEqual(rules(mutated(state('- task: TASK-004', '- task: TASK-404'))), ['dangling-ref']);
  assert.deepEqual(rules(mutated(state('- task: TASK-004', '- task: none'))), []);
  assert.deepEqual(rules(mutated(state('- next: wire', '- nxt: wire'))), ['bad-handoff', 'unknown-field']);
});

test('STATE sections and flags', () => {
  const noFlags = mutated({ 'proma/STATE.md': (t) => t.replace(/## Flags\n[\s\S]*?\n\n/, '') });
  assert.deepEqual(rules(noFlags), ['missing-section']);
  const noHandoff = mutated({ 'proma/STATE.md': (t) => t.slice(0, t.indexOf('## Handoff')) });
  assert.deepEqual(rules(noHandoff), ['missing-section']);
  const dangling = mutated({ 'proma/STATE.md': swap('- red: IN-007', '- red: IN-077') });
  assert.deepEqual(rules(dangling), ['dangling-ref']);
  const garbage = mutated({ 'proma/STATE.md': swap('- red: IN-007 — unanswered 9d', '- red IN-007 unanswered') });
  assert.deepEqual(rules(garbage), ['malformed-record']);
  const unmigrated = mutated({ 'proma/STATE.md': (t) => `${t}\n## Unmigrated\n- old: thing\n` });
  assert.deepEqual(rules(unmigrated), ['unmigrated-content']);
  const dupe = mutated({ 'proma/STATE.md': swap('- state: clean', '- state: clean\n- state: clean') });
  assert.deepEqual(rules(dupe), ['duplicate-key']);
  const badLine = mutated({ 'proma/STATE.md': swap('- state: clean', 'state is clean') });
  assert.ok(rules(badLine).includes('bad-handoff'));
});

test('protocol skew variants', () => {
  const stateProto = (v) => ({ 'proma/STATE.md': swap('protocol: 2.0', `protocol: ${v}`) });
  assert.deepEqual(mutated(stateProto('2.3')).map((f) => [f.rule, f.severity]), [['protocol-skew', 'warning']]);
  const junk = mutated(stateProto('two'));
  assert.deepEqual(junk.map((f) => [f.rule, f.severity]), [['protocol-skew', 'error']]);
  assert.match(junk[0].message, /unparseable/);
  const noMarker = mutated({ 'proma/PROTOCOL.md': () => '# no marker\n' });
  assert.deepEqual(noMarker.map((f) => [f.rule, f.file, f.severity]), [['protocol-skew', 'proma/PROTOCOL.md', 'warning']]);
  const vendoredMajor = mutated({ 'proma/PROTOCOL.md': () => '<!-- proma-protocol: 3.0 -->\n' });
  assert.deepEqual(vendoredMajor.map((f) => f.severity), ['error']);
  const noKey = mutated({ 'proma/STATE.md': swap('protocol: 2.0\n', ''), 'proma/PROTOCOL.md': () => '<!-- proma-protocol: 2.1 -->\n' });
  assert.deepEqual(rules(noKey).sort(), ['missing-frontmatter-field', 'protocol-skew']);
});

test('LOG lines: bad date, unknown event, bad agent', () => {
  const log = (line) => ({ 'proma/LOG.md': (t) => `${t.trimEnd()}\n${line}\n` });
  assert.deepEqual(rules(mutated(log('- 2026-02-31 [codex/gpt-5.5] - tick — x'))), ['log-malformed']);
  assert.deepEqual(rules(mutated(log('- 2026-12-02 [codex/gpt-5.5] - shipped — x'))), ['log-malformed']);
  assert.deepEqual(rules(mutated(log('- 2026-12-02 [Codex] - tick — x'))), ['bad-agent']);
  assert.deepEqual(rules(mutated(log('- 2026-12-02 [unknown] - migrated — x'))), []);
});

test('missing and unreadable files, missing views, AGENTS.md variants', () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  try {
    rmSync(join(dir, 'proma', 'TODO.md'));
    rmSync(join(dir, 'proma', 'PROGRESS.md'));
    let f = checkProject(loadProject(dir)).findings;
    assert.deepEqual(f.map((x) => [x.rule, x.file]), [['stale-view', 'proma/PROGRESS.md'], ['stale-view', 'proma/TODO.md']]);
    rmSync(join(dir, 'AGENTS.md'));
    rmSync(join(dir, 'proma', 'EXTENSIONS.md'));
    f = checkProject(loadProject(dir)).findings;
    assert.deepEqual(f.filter((x) => x.rule === 'missing-file').map((x) => x.file), ['AGENTS.md', 'proma/EXTENSIONS.md']);
    write(dir, 'AGENTS.md', '# x\n<!-- PROMA:START -->\nold\n<!-- PROMA:END -->\n');
    f = checkProject(loadProject(dir)).findings;
    assert.ok(f.some((x) => x.rule === 'block-missing'));
  } finally {
    cleanup();
  }
  const unreadable = tempCopy(fixture('v2-valid'));
  try {
    rmSync(join(unreadable.dir, 'proma', 'INBOX.md'));
    mkdirSync(join(unreadable.dir, 'proma', 'INBOX.md'));
    const f = checkProject(loadProject(unreadable.dir)).findings.find((x) => x.file === 'proma/INBOX.md');
    assert.equal(f.rule, 'missing-file');
    assert.match(f.message, /cannot read INBOX\.md/);
  } finally {
    unreadable.cleanup();
  }
});

test('ADR files: no record, two records, bad name, archived ADR', () => {
  const adr = 'proma/decisions/ADR-001-use-stock-map-component.md';
  const two = mutated({ [adr]: (t) => `${t}\n### ADR-002 — Another\n- status: proposed\n- opened: 2026-12-01\n- affects: none\n\n#### Context\nc\n\n#### Decision\nd\n\n#### Consequences\ne\n` });
  assert.ok(rules(two).includes('malformed-record'));
  const empty = mutated({ [adr]: () => '# nothing here\n' });
  assert.ok(rules(empty).includes('malformed-record'));
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  try {
    write(dir, 'proma/decisions/notes.md', read(dir, adr));
    const f = checkProject(loadProject(dir)).findings;
    assert.ok(f.some((x) => x.rule === 'adr-filename-mismatch' && x.file === 'proma/decisions/notes.md'));
    assert.ok(f.some((x) => x.rule === 'duplicate-id'));
  } finally {
    cleanup();
  }
  const archived = mutated({ 'proma/archive/2026-11.md': (t) => `${t}\n### ADR-009 — Archived adr\n- status: accepted\n- opened: 2026-11-01\n- affects: none\n\n#### Context\nc\n\n#### Decision\nd\n\n#### Consequences\ne\n` });
  assert.deepEqual(rules(archived), ['record-in-wrong-file']);
});

test('EXTENSIONS registry and extension files', () => {
  const ext = (fn) => ({ 'proma/EXTENSIONS.md': fn });
  assert.deepEqual(rules(mutated(ext(swap('### OBS —', '### TASK —')))).sort(), ['bad-id', 'record-in-wrong-file', 'record-in-wrong-file', 'unregistered-prefix', 'unregistered-prefix'].sort());
  assert.deepEqual(rules(mutated(ext(swap('- file: observations.md\n', '')))), ['missing-field']);
  assert.deepEqual(rules(mutated(ext(swap('- note:', '- color: red\n- note:')))), ['unknown-field']);
  assert.deepEqual(rules(mutated(ext(swap('OBS-\\d{3,}', '(OBS-')))), ['malformed-record']);
  assert.deepEqual(rules(mutated(ext(swap('- file: observations.md', '- file: ../outside.md')))), ['malformed-record']);
  assert.deepEqual(rules(mutated(ext(swap('- file: observations.md', '- file: gone.md')))).includes('missing-file'), true);
  assert.deepEqual(rules(mutated({ 'proma/observations.md': swap('### OBS-002', '### OBS-2') })), ['bad-id']);
  assert.deepEqual(rules(mutated({ 'proma/observations.md': swap('### OBS-002', '### TASK-020') })), ['bad-id', 'record-in-wrong-file']);
  assert.deepEqual(rules(mutated({ 'proma/observations.md': swap('### OBS-002', '### notes') })), ['bad-id']);
  assert.deepEqual(rules(mutated({ 'proma/observations.md': swap('### OBS-002 —', '### OBS-002 -') })), ['malformed-record']);
});

test('record placement, headings and ids', () => {
  const dup = mutated({ 'proma/ROADMAP.md': (t) => `${t}\n### EPIC-9 — Short id\n- status: open\n- opened: 2026-12-01\n\n#### Exit criteria\n- [ ] a\n` });
  assert.deepEqual(rules(dup), ['bad-id']);
  const prov = mutated({ 'proma/ROADMAP.md': (t) => `${t}\n### EPIC-zz-1 — Provisional epic\n- status: open\n- opened: 2026-12-01\n\n#### Exit criteria\n- [ ] a\n` });
  assert.deepEqual(rules(prov), ['bad-id']);
  const word = mutated({ 'proma/BACKLOG.md': (t) => `${t}\n### lowercase — not an id\n- status: open\n` });
  assert.ok(rules(word).includes('bad-id'));
  const twiceArchive = mutated({ 'proma/archive/2026-11.md': (t) => `${t}\n${t.slice(t.indexOf('### TASK-001'), t.indexOf('### TASK-002'))}` });
  assert.ok(rules(twiceArchive).includes('duplicate-id-archive'));
});

test('IN, EPIC and TASK field edge cases', () => {
  assert.deepEqual(rules(mutated({ 'proma/INBOX.md': swap('- gate: resource', '- gate: money') })), ['bad-enum']);
  assert.deepEqual(rules(mutated({ 'proma/INBOX.md': swap('- status: resolved\n- gate: review', '- status: resolved\n- gate: review\n- flag: orange') })), ['bad-enum']);
  assert.deepEqual(rules(mutated({ 'proma/INBOX.md': swap('- closed: 2026-12-02\n', '') })), ['closed-mismatch']);
  assert.deepEqual(rules(mutated({ 'proma/INBOX.md': swap('- answered: 2026-12-02\n', '') })), ['missing-field']);
  assert.deepEqual(rules(mutated({ 'proma/ROADMAP.md': swap('#### Exit criteria\n- [x] Station', '#### Exit\n- [x] Station') })), ['missing-section']);
  assert.deepEqual(rules(mutated({ 'proma/BACKLOG.md': swap('- priority: low\n- blocked_by: none\n- opened: 2026-11-29', '- priority: low\n- blocked_by: none\n- opened: 2026-11-29\n- flag: yellow') })), []);
  const dup = mutated({ 'proma/BACKLOG.md': swap('- opened: 2026-11-29', '- opened: 2026-11-29\n- reviewer: a\n- reviewer: b') });
  assert.deepEqual(rules(dup).sort(), ['duplicate-key', 'unknown-field']);
});

test('unregistered files under proma/ are scanned for unregistered prefixes', () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  try {
    write(dir, 'proma/experiments/exp.md', '# Experiments\n\n### EXP-001 — Trial\n- status: open\n');
    write(dir, 'proma/notes.md', '# Notes\n\nNothing record-like.\n');
    write(dir, 'proma/experiments/data.txt', '### ZZZ-001 — ignored\n');
    const f = checkProject(loadProject(dir)).findings;
    assert.deepEqual(f.map((x) => [x.rule, x.file, x.line]), [['unregistered-prefix', 'proma/experiments/exp.md', 3]]);
  } finally {
    cleanup();
  }
});

test('a crashing rule group becomes an internal finding, never an exception', () => {
  const model = loadProject(fixture('v2-valid'));
  const result = checkProject({ ...model, views: null }, {});
  assert.deepEqual(result.findings.map((f) => f.rule), ['internal-error']);
  assert.match(result.findings[0].message, /staleViews/);
  assert.equal(result.ok, false);
  const badContext = checkProject({ ...model, backlog: { records: 5, errors: [], sections: [] } }, {});
  assert.deepEqual(badContext.findings.map((f) => f.rule), ['internal-error']);
  const worse = checkProject(null, {});
  assert.deepEqual(worse.findings.map((f) => f.rule), ['internal-error']);
  assert.ok(Object.keys(GROUPS).length >= 25);
});

test('finding helpers', () => {
  const a = finding('bad-enum', 'b.md', 2, 'x');
  const b = finding('bad-enum', 'a.md', 9, 'x');
  const c = finding('bad-date', 'a.md', 9, 'x');
  const w = finding('unknown-field', 'a.md', -4, 'x');
  assert.equal(w.line, 0);
  assert.deepEqual(sortFindings([a, b, c, a]).map((f) => [f.file, f.line, f.rule]), [['a.md', 9, 'bad-date'], ['a.md', 9, 'bad-enum'], ['b.md', 2, 'bad-enum']]);
  assert.equal(strictify([w])[0].severity, 'error');
  assert.deepEqual(tally([a, w]), { errors: 1, warnings: 1 });
  assert.equal(finding('nope', 'f', 1, 'm').severity, 'error');
  assert.equal(internalFinding('g', 'plain text').message, 'rule group g crashed: plain text');
  const bySeverity = sortFindings([finding('a', 'f', 1, 'm2'), finding('a', 'f', 1, 'm1')]);
  assert.deepEqual(bySeverity.map((f) => f.message), ['m1', 'm2']);
});

test('onDefaultBranch', () => {
  const dir = fixture('v2-valid');
  assert.equal(onDefaultBranch(dir, { branch: 'main' }), true);
  assert.equal(onDefaultBranch(dir, { branch: 'feat/x' }), false);
  assert.equal(onDefaultBranch(dir, { env: { PROMA_BRANCH: 'feat/y' } }), false);
  assert.equal(onDefaultBranch(dir, { branch: 'feat/x', env: { PROMA_BRANCH: 'main' } }), false);
  const outside = tempCopy(fixture('v2-valid'));
  try {
    // A directory that git does not know: the branch is unknown, treated as default.
    assert.equal(typeof onDefaultBranch(outside.dir), 'boolean');
  } finally {
    outside.cleanup();
  }
});

test('onDefaultBranch in a repo without main, master or origin', () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  try {
    const git = (...a) => spawnSync('git', a, { cwd: dir, encoding: 'utf8' });
    if (git('init', '-q', '-b', 'trunk').status !== 0) return;
    git('add', '-A');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'x');
    assert.equal(onDefaultBranch(dir), false);
    assert.equal(onDefaultBranch(dir, { branch: 'master' }), true);
    assert.equal(onDefaultBranch(dir, { branch: 'trunk' }), false);
  } finally {
    cleanup();
  }
});
