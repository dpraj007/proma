// Fixture-driven tests for `proma check`: one test per v2-invalid fixture,
// plus the clean and v1 corpus. Messages are informational: rule, severity,
// file and line must match expect.json exactly; the message must contain the
// expected text (a few foundation-worded messages are listed in MESSAGE_EXEMPT).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fixture } from './_helpers.mjs';
import { budget } from './_perf.mjs';
import { loadProject } from '../../cli/lib/project.mjs';
import { checkProject } from '../../cli/lib/check/index.mjs';
import { RULE_NAMES } from '../../cli/lib/spec.mjs';

// The foundation parser words these itself ('frontmatter not closed'); the
// secret message is redacted around the secret.
const MESSAGE_EXEMPT = new Set(['malformed-frontmatter']);

const invalidDir = fixture('v2-invalid');
const names = readdirSync(invalidDir).sort();
const expectOf = (name) => JSON.parse(readFileSync(join(invalidDir, name, 'expect.json'), 'utf8'));
const pick = (f) => ({ rule: f.rule, severity: f.severity, file: f.file, line: f.line });

function run(name, extra = {}) {
  const dir = join(invalidDir, name);
  const expect = expectOf(name);
  const prev = expect.prev ? loadProject(join(dir, expect.prev)) : undefined;
  return { expect, result: checkProject(loadProject(dir), { onDefaultBranch: true, prev, ...extra }) };
}

test('v2-valid has zero findings', () => {
  const result = checkProject(loadProject(fixture('v2-valid')), { onDefaultBranch: true });
  assert.deepEqual(result.findings, []);
  assert.equal(result.ok, true);
  assert.equal(result.errors, 0);
  assert.equal(result.warnings, 0);
});

for (const name of names) {
  test(`v2-invalid/${name} reports exactly its expected finding`, () => {
    const { expect, result } = run(name);
    assert.deepEqual(result.findings.map(pick), [pick(expect)]);
    const [found] = result.findings;
    if (!MESSAGE_EXEMPT.has(expect.rule)) assert.ok(found.message.includes(expect.message), `${found.message} should contain ${expect.message}`);
    assert.equal(typeof found.message, 'string');
  });

  test(`v2-invalid/${name} under --strict`, () => {
    const { expect, result } = run(name, { strict: true });
    const severity = expect.strict_severity ?? 'error';
    assert.deepEqual(result.findings.map((f) => f.severity), [severity]);
    assert.equal(result.ok, severity !== 'error');
  });
}

test('every section 22 rule is covered by a fixture', () => {
  const covered = new Set(names.map((n) => expectOf(n).rule));
  for (const rule of RULE_NAMES) assert.ok(covered.has(rule), `no fixture for ${rule}`);
  assert.ok(names.length >= 44);
});

test('provisional-id is silent off the default branch', () => {
  const dir = join(invalidDir, 'provisional-id');
  const result = checkProject(loadProject(dir), { onDefaultBranch: false, strict: true });
  assert.deepEqual(result.findings, []);
});

test('illegal-transition is skipped without a previous snapshot', () => {
  const dir = join(invalidDir, 'illegal-transition');
  const result = checkProject(loadProject(dir), { onDefaultBranch: true });
  assert.deepEqual(result.findings, []);
});

for (const name of ['v1-clean', 'v1-drifty']) {
  test(`${name} yields many findings, no internal error, in under 1 s`, () => {
    const model = loadProject(fixture(name));
    const started = process.hrtime.bigint();
    const result = checkProject(model, { onDefaultBranch: true });
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    assert.ok(ms < budget(1000), `took ${ms} ms`);
    assert.ok(result.findings.length >= 10, `only ${result.findings.length} findings`);
    assert.equal(result.findings.some((f) => f.rule === 'internal-error'), false);
    for (const f of result.findings) {
      assert.ok(f.rule && f.file !== undefined && Number.isInteger(f.line) && f.message, JSON.stringify(f));
      assert.ok(RULE_NAMES.includes(f.rule), f.rule);
    }
  });
}

test('findings are sorted by file, line, then rule', () => {
  const { findings } = checkProject(loadProject(fixture('v1-drifty')), { onDefaultBranch: true });
  for (let i = 1; i < findings.length; i += 1) {
    const [a, b] = [findings[i - 1], findings[i]];
    const key = (f) => [f.file, f.line, f.rule];
    const [ka, kb] = [key(a), key(b)];
    const cmp = (ka[0] < kb[0] ? -1 : ka[0] > kb[0] ? 1 : 0) || ka[1] - kb[1] || (ka[2] < kb[2] ? -1 : ka[2] > kb[2] ? 1 : 0);
    assert.ok(cmp <= 0, `${JSON.stringify(a)} before ${JSON.stringify(b)}`);
  }
});
