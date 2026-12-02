// Secret redaction: every match is redacted, every finding message is redacted
// centrally, parser errors that quote a raw line never leak, and the patterns are linear.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { redactSecrets, findSecrets, redactedSnippet } from '../../cli/lib/redact.mjs';
import { redactSecrets as exported, secrets } from '../../cli/lib/check/secrets.mjs';
import { finding } from '../../cli/lib/check/finding.mjs';
import { checkProject } from '../../cli/lib/check/index.mjs';
import { loadProject } from '../../cli/lib/project.mjs';
import { parseRecords } from '../../cli/lib/records.mjs';
import { parseState } from '../../cli/lib/state.mjs';
import { parseFrontmatter } from '../../cli/lib/frontmatter.mjs';
import command from '../../cli/commands/check.mjs';
import { fixture, tempCopy } from './_helpers.mjs';
import { budget } from './_perf.mjs';

const GH = `ghp_${'a1B2'.repeat(9)}`; // ghp_ + 36 characters
const AWS1 = 'AKIAABCDEFGHIJKLMNOP';
const AWS2 = 'AKIAQRSTUVWXYZ234567';
const BOUND_MS = budget(500);

const timed = (fn) => {
  const start = process.hrtime.bigint();
  fn();
  return Number(process.hrtime.bigint() - start) / 1e6;
};

test('check/secrets re-exports the shared redactSecrets', () => {
  assert.equal(exported, redactSecrets);
});

test('two keys of the same pattern on one line are both redacted', () => {
  const out = redactSecrets(`first ${AWS1} and second ${AWS2} done`);
  assert.equal(out, 'first [redacted] and second [redacted] done');
  assert.equal(redactSecrets(`${GH} ${GH}`), '[redacted] [redacted]');
});

test('different patterns, captured groups and adjacent matches are all redacted', () => {
  const line = `url https://bob:hunter2pw@example.com/x token: abc123def456ghi789 key ${AWS1} ${GH}`;
  const out = redactSecrets(line);
  for (const leaked of ['hunter2pw', 'abc123def456ghi789', AWS1, GH]) assert.ok(!out.includes(leaked), leaked);
  assert.match(out, /^url https:\/\/bob:\[redacted\]@example\.com\/x token: \[redacted\] key/);
});

test('redaction leaves ordinary text untouched and tolerates non-strings', () => {
  assert.equal(redactSecrets('nothing to see: TASK-001 token handling'), 'nothing to see: TASK-001 token handling');
  assert.equal(redactSecrets(undefined), '');
  assert.equal(redactSecrets(42), '42');
  assert.deepEqual(findSecrets('x'), []);
});

test('redactedSnippet redacts before it truncates, so a cut cannot leave a secret prefix', () => {
  const text = `${'x'.repeat(190)} ${GH}`;
  const out = redactedSnippet(text);
  assert.ok(!out.includes('ghp_'));
  assert.ok(out.length <= 220);
  assert.equal(redactedSnippet('short'), 'short');
});

test('finding() redacts every message, whatever the rule', () => {
  const f = finding('bad-id', 'proma/BACKLOG.md', 3, `${GH} is not an ID, also ${AWS1} and ${AWS2}`);
  assert.equal(f.message, '[redacted] is not an ID, also [redacted] and [redacted]');
  assert.ok(!finding('malformed-record', 'f', 1, `bad field line: - token: ${GH}`).message.includes('ghp_'));
});

test('the secret-pattern finding redacts both keys and names the first pattern', () => {
  const model = { files: new Map([['proma/LOG.md', { text: `- note ${AWS1} and ${AWS2}\n` }]]) };
  const [hit] = secrets({ model });
  assert.equal(hit.rule, 'secret-pattern');
  assert.ok(!hit.message.includes('AKIA'), hit.message);
  assert.match(hit.message, /^AWS access key id: - note \[redacted\] and \[redacted\]$/);
});

test('parsers redact the raw line they quote in their error messages', () => {
  const bad = `- not a field ${GH}`;
  const recs = parseRecords(`### TASK-001 — t\n${bad}\n### ${GH} - hyphen heading\n`);
  const messages = recs.errors.map((e) => e.message).join('\n');
  assert.match(messages, /bad field line/);
  assert.match(messages, /bad heading/);
  assert.ok(!messages.includes('ghp_'), messages);
  const st = parseState(`---\na: b\n---\n## Flags\nrandom ${GH}\n\n## Handoff\nfree text ${GH}\n`);
  assert.ok(![...st.flags.errors, ...st.handoff.errors].some((e) => e.message.includes('ghp_')));
  const fm = parseFrontmatter(`---\nlist:\n- ${GH}\n---\n`);
  assert.ok(!fm.errors.some((e) => e.message.includes('ghp_')));
});

test('a malformed field line with a token is redacted in text and --json output of check', async () => {
  const t = tempCopy(fixture('v2-valid'));
  try {
    const p = join(t.dir, 'proma', 'BACKLOG.md');
    writeFileSync(p, readFileSync(p, 'utf8').replace('- status: in_progress', `- status: in_progress\n- bad field ${GH}`));
    const run = async (args) => {
      const out = [];
      const err = [];
      const code = await command.run(args, { cwd: t.dir, env: {}, stdout: (s) => out.push(s), stderr: (s) => err.push(s) });
      return { code, out: out.join(''), err: err.join('') };
    };
    const text = await run([]);
    const json = await run(['--json']);
    assert.match(text.out + json.out, /bad field line/, 'the finding itself is still reported');
    for (const stream of [text.out, text.err, json.out, json.err]) assert.ok(!stream.includes('ghp_'), 'no token prefix in output');
    const parsed = JSON.parse(json.out);
    assert.ok(parsed.findings.some((f) => f.rule === 'malformed-record' && f.message.includes('[redacted]')));
  } finally {
    t.cleanup();
  }
});

test('secrets elsewhere in a finding (heading id, extension file names) never reach check output', () => {
  const t = tempCopy(fixture('v2-valid'));
  try {
    const p = join(t.dir, 'proma', 'BACKLOG.md');
    writeFileSync(p, `${readFileSync(p, 'utf8')}\n### ${GH} — leaked as an id\n- status: open\n`);
    const result = checkProject(loadProject(t.dir));
    assert.ok(!JSON.stringify(result).includes('ghp_'));
  } finally {
    t.cleanup();
  }
});

test('secret patterns stay linear on adversarial lines', () => {
  const lines = {
    'jwt-ish run': 'eyJ-'.repeat(50_000),
    'url-ish run': 'a.'.repeat(100_000),
    'scheme run': 'a://'.repeat(50_000),
    'colon run': `a://x:${'y:'.repeat(50_000)}`,
    'token words': 'token: '.repeat(30_000),
    'password spaces': `password${' '.repeat(100_000)}x`,
    'ghp prefixes': 'ghp_'.repeat(50_000),
    'ghp long run': `ghp_${'a'.repeat(200_000)}_`,
    'sk prefixes': 'sk-'.repeat(60_000),
    'key assignments': 'api_key=aaaaaaaaaaaa '.repeat(10_000),
    'github_pat run': `github_pat_${'a'.repeat(200_000)}-`,
  };
  for (const [name, line] of Object.entries(lines)) {
    const ms = timed(() => redactSecrets(line));
    assert.ok(ms < BOUND_MS, `${name}: ${ms.toFixed(0)} ms`);
  }
});

test('finding() caps a quoted raw line at 400 characters after redacting it', () => {
  const long = `${'y'.repeat(380)} ${GH} ${'z'.repeat(300)}`;
  const f = finding('log-malformed', 'proma/LOG.md', 4, long);
  assert.ok(f.message.length <= 403, `${f.message.length}`);
  assert.ok(f.message.endsWith('...'));
  assert.ok(!f.message.includes('ghp_'));
  assert.equal(finding('bad-id', 'f', 1, 'short').message, 'short');
});
