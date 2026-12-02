// The `proma check` command module: arguments, text and JSON output, --strict, exit codes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fixture, tempCopy, tempDir } from './_helpers.mjs';
import command, { parseArgs } from '../../cli/commands/check.mjs';

function capture(cwd, env = {}) {
  const out = [];
  const err = [];
  return { io: { cwd, env, stdout: (s) => out.push(s), stderr: (s) => err.push(s) }, out: () => out.join(''), err: () => err.join('') };
}

async function runCheck(args, cwd, env) {
  const c = capture(cwd, env);
  const code = await command.run(args, c.io);
  return { code, out: c.out(), err: c.err() };
}

const invalid = (name) => fixture('v2-invalid', name);

test('module contract', () => {
  assert.equal(command.name, 'check');
  assert.equal(typeof command.summary, 'string');
  assert.match(command.usage, /proma check/);
  assert.equal(typeof command.run, 'function');
});

test('clean project exits 0 and prints nothing on stdout', async () => {
  const r = await runCheck([], fixture('v2-valid'));
  assert.equal(r.code, 0);
  assert.equal(r.out, '');
  assert.match(r.err, /ok/);
});

test('errors exit 1 with file:line: severity rule: message lines', async () => {
  const r = await runCheck([], invalid('bad-enum'));
  assert.equal(r.code, 1);
  assert.match(r.out, /^proma\/BACKLOG\.md:32: error bad-enum: status=started\n$/);
  assert.match(r.err, /1 error, 0 warnings/);
});

test('warnings alone exit 0; --strict turns them into errors (exit 1)', async () => {
  const warn = await runCheck([], invalid('unknown-field'));
  assert.equal(warn.code, 0);
  assert.match(warn.out, /: warning unknown-field: reviewer/);
  const strict = await runCheck(['--strict'], invalid('unknown-field'));
  assert.equal(strict.code, 1);
  assert.match(strict.out, /: error unknown-field: reviewer/);
});

test('--json prints { ok, errors, warnings, findings }', async () => {
  const badRun = await runCheck(['--json'], invalid('bad-enum'));
  const bad = JSON.parse(badRun.out);
  assert.equal(badRun.code, 1);
  assert.deepEqual(Object.keys(bad), ['ok', 'errors', 'warnings', 'findings']);
  assert.equal(bad.ok, false);
  assert.equal(bad.errors, 1);
  assert.equal(bad.warnings, 0);
  assert.deepEqual(Object.keys(bad.findings[0]), ['rule', 'severity', 'file', 'line', 'message']);
  const good = JSON.parse((await runCheck(['--json'], fixture('v2-valid'))).out);
  assert.deepEqual(good, { ok: true, errors: 0, warnings: 0, findings: [] });
});

test('--root selects the project and relative paths resolve against io.cwd', async () => {
  assert.equal((await runCheck(['--root', 'v2-valid', '--json'], fixture())).code, 0);
  assert.equal((await runCheck(['--root=v2-valid'], fixture())).code, 0);
});

test('the root is found by walking up from a subdirectory', async () => {
  const r = await runCheck([], join(fixture('v2-valid'), 'proma', 'archive'));
  assert.equal(r.code, 0);
});

test('--prev enables illegal-transition', async () => {
  const dir = invalid('illegal-transition');
  assert.equal((await runCheck([], dir)).code, 0);
  const r = await runCheck(['--prev', join(dir, 'prev')], dir);
  assert.equal(r.code, 1);
  assert.match(r.out, /BACKLOG\.md:5: error illegal-transition: TASK-003 done -> open/);
});

test('provisional-id: warning, or error under --strict, on the default branch; silent elsewhere', async () => {
  const dir = invalid('provisional-id');
  const warn = await runCheck(['--branch', 'main'], dir);
  assert.equal(warn.code, 0);
  assert.match(warn.out, /warning provisional-id: TASK-lhnorth-1/);
  const strict = await runCheck(['--strict', '--branch', 'main'], dir);
  assert.equal(strict.code, 1);
  assert.match(strict.out, /error provisional-id/);
  const task = await runCheck(['--strict', '--branch', 'feat/telemetry'], dir);
  assert.equal(task.code, 0);
  assert.equal(task.out, '');
  const env = await runCheck(['--strict'], dir, { PROMA_BRANCH: 'feat/x' });
  assert.equal(env.code, 0);
});

test('git branch detection: default branch is strict, a task branch is not', async () => {
  const { dir, cleanup } = tempCopy(invalid('provisional-id'));
  try {
    const git = (...a) => spawnSync('git', a, { cwd: dir, encoding: 'utf8' });
    if (git('init', '-q', '-b', 'main').status !== 0) return;
    git('add', '-A');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'x');
    assert.equal((await runCheck(['--strict'], dir)).code, 1);
    git('checkout', '-q', '-b', 'feat/x');
    assert.equal((await runCheck(['--strict'], dir)).code, 0);
  } finally {
    cleanup();
  }
});

test('usage errors exit 2', async () => {
  for (const args of [['--nope'], ['--prev'], ['--root'], ['--strict=1'], ['stray']]) {
    const r = await runCheck(args, fixture('v2-valid'));
    assert.equal(r.code, 2, args.join(' '));
    assert.match(r.err, /proma check:/);
  }
});

test('missing project, bad --root and bad --prev exit 2', async () => {
  const empty = tempDir();
  try {
    const none = await runCheck([], empty.dir);
    assert.equal(none.code, 2);
    assert.match(none.err, /no project root/);
    assert.equal((await runCheck(['--root', join(empty.dir, 'absent')], empty.dir)).code, 2);
    mkdirSync(join(empty.dir, 'sub'));
    const noProma = await runCheck(['--root', join(empty.dir, 'sub')], empty.dir);
    assert.equal(noProma.code, 2);
    assert.match(noProma.err, /not a ProMa project/);
  } finally {
    empty.cleanup();
  }
  const prev = await runCheck(['--prev', 'does-not-exist'], fixture('v2-valid'));
  assert.equal(prev.code, 2);
});

test('--help prints usage and exits 0', async () => {
  const r = await runCheck(['--help'], fixture('v2-valid'));
  assert.equal(r.code, 0);
  assert.match(r.out, /Usage: proma check/);
  assert.equal((await runCheck(['-h'], fixture('v2-valid'))).code, 0);
});

test('malformed input never crashes: junk bytes, a directory in place of a file', async () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  try {
    writeFileSync(join(dir, 'proma', 'BACKLOG.md'), Buffer.from([0xff, 0xfe, 0x00, 0x23, 0x23, 0x23, 0x20, 0x0a]));
    rmSync(join(dir, 'proma', 'LOG.md'));
    mkdirSync(join(dir, 'proma', 'LOG.md'));
    const r = await runCheck(['--json'], dir);
    assert.ok([0, 1].includes(r.code), `exit ${r.code}`);
    const parsed = JSON.parse(r.out);
    assert.ok(parsed.findings.some((f) => f.rule === 'missing-file' && f.file === 'proma/LOG.md'));
  } finally {
    cleanup();
  }
});

test('an internal fault exits 2 instead of throwing', async () => {
  const err = [];
  const code = await command.run([], { stdout: () => {}, stderr: (s) => err.push(s) });
  assert.equal(code, 2);
  assert.match(err.join(''), /internal error/);
});

test('parseArgs', () => {
  assert.deepEqual(parseArgs(['--strict', '--json']).options, { strict: true, json: true, help: false, prev: null, root: null, branch: null });
  assert.equal(parseArgs(['--prev', 'a', '--root', 'b', '--branch', 'c']).options.branch, 'c');
  assert.match(parseArgs(['--x']).error, /unknown argument/);
});
