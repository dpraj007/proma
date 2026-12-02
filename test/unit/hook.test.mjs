import { test } from 'node:test';
import { performance } from 'node:perf_hooks';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PassThrough } from 'node:stream';
import hook from '../../cli/commands/hook.mjs';
import { MAX_CONTEXT_CHARS, buildContext, formatOutput, readStdin, workspaceFrom } from '../../cli/lib/hook.mjs';
import { REPO, fixture, readLf, tempCopy, tempDir } from './_helpers.mjs';

function makeIo(cwd, { stdin = '', today = '2026-12-09' } = {}) {
  const out = [];
  const err = [];
  return { io: { cwd, env: { PROMA_TODAY: today }, stdin, stdout: (s) => out.push(s), stderr: (s) => err.push(s) }, out, err };
}
const runHook = async (args, cwd, opts) => {
  const ctx = makeIo(cwd, opts);
  const code = await hook.run(args, ctx.io);
  return { code, stdout: ctx.out.join(''), stderr: ctx.err.join('') };
};
const claudeContext = (stdout) => JSON.parse(stdout).hookSpecificOutput.additionalContext;

test('command contract', () => {
  assert.equal(hook.name, 'hook');
  assert.match(hook.usage, /session-start/);
});

test('default claude format: hookSpecificOutput.additionalContext', async () => {
  const { code, stdout, stderr } = await runHook(['session-start'], fixture('v2-valid'));
  assert.equal(code, 0);
  assert.equal(stderr, '');
  assert.ok(stdout.endsWith('\n'));
  const parsed = JSON.parse(stdout);
  assert.equal(parsed.hookSpecificOutput.hookEventName, 'SessionStart');
  assert.equal(parsed.hookSpecificOutput.additionalContext,
    'ProMa: current task TASK-004 (in_progress). 3 open INBOX items (3 red). Daily tick overdue since 2026-12-02 — run the tick before new work. Read proma/PROTOCOL.md before editing proma/.');
});

test('agy format: injectSteps systemMessage', async () => {
  for (const args of [['session-start', '--format', 'agy'], ['session-start', '--format=agy']]) {
    const { code, stdout } = await runHook(args, fixture('v2-valid'));
    assert.equal(code, 0);
    const parsed = JSON.parse(stdout);
    assert.deepEqual(Object.keys(parsed), ['injectSteps']);
    assert.match(parsed.injectSteps[0].systemMessage.systemMessage, /^ProMa: current task TASK-004/);
  }
});

test('text format: plain text, no JSON', async () => {
  const { code, stdout } = await runHook(['session-start', '--format', 'text'], fixture('v2-valid'));
  assert.equal(code, 0);
  assert.match(stdout, /^ProMa: current task TASK-004 \(in_progress\)\. .* Read proma\/PROTOCOL\.md before editing proma\/\.\n$/);
  assert.doesNotMatch(stdout, /[{}]/);
});

test('explicit format wins over the environment: no sniffing of harness variables', async () => {
  const ctx = makeIo(fixture('v2-valid'));
  ctx.io.env = { ...ctx.io.env, CLAUDE_PLUGIN_ROOT: '/x', GEMINI_CLI: '1', CODEX_HOME: '/y' };
  await hook.run(['session-start', '--format', 'text'], ctx.io);
  assert.match(ctx.out.join(''), /^ProMa: /);
  const gemini = await runHook(['session-start', '--format', 'gemini'], fixture('v2-valid'));
  assert.ok(JSON.parse(gemini.stdout).hookSpecificOutput, 'gemini is an alias of claude');
});

test('an unknown format warns on stderr and falls back to claude, still exit 0', async () => {
  const { code, stdout, stderr } = await runHook(['session-start', '--format', 'bogus'], fixture('v2-valid'));
  assert.equal(code, 0);
  assert.match(stderr, /unknown format "bogus"/);
  assert.ok(JSON.parse(stdout).hookSpecificOutput);
});

test('no proma/ directory: prints nothing and exits 0', async () => {
  const { dir, cleanup } = tempDir();
  for (const format of ['claude', 'agy', 'text']) {
    const { code, stdout, stderr } = await runHook(['session-start', '--format', format], dir);
    assert.equal(code, 0);
    assert.equal(stdout, '');
    assert.equal(stderr, '');
  }
  cleanup();
});

test('stdin JSON names the workspace (cwd, workspaceRoot, workspace_path)', async () => {
  const { dir, cleanup } = tempDir();
  for (const key of ['cwd', 'workspaceRoot', 'workspace_path']) {
    const stdin = JSON.stringify({ [key]: fixture('v2-valid'), session_id: 'x' });
    const { code, stdout } = await runHook(['session-start'], dir, { stdin });
    assert.equal(code, 0);
    assert.match(claudeContext(stdout), /TASK-004/, key);
  }
  const bad = await runHook(['session-start'], fixture('v2-valid'), { stdin: 'not json {' });
  assert.match(claudeContext(bad.stdout), /TASK-004/, 'garbage stdin falls back to the process cwd');
  cleanup();
});

test('workspaceFrom ignores non-strings and empty values', () => {
  assert.equal(workspaceFrom('{"cwd": 5}'), null);
  assert.equal(workspaceFrom('{"cwd": " "}'), null);
  assert.equal(workspaceFrom('[]'), null);
  assert.equal(workspaceFrom('null'), null);
  assert.equal(workspaceFrom('{"workspaceRoot": "/w"}'), '/w');
});

test('context content: fresh tick, yellow and red counts, answers to apply, relay warning', async () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  let ctx = await runHook(['session-start'], dir, { today: '2026-12-02' });
  assert.equal(claudeContext(ctx.stdout),
    'ProMa: current task TASK-004 (in_progress). 3 open INBOX items (1 red, 1 yellow). Read proma/PROTOCOL.md before editing proma/.');
  const inbox = readLf(join(dir, 'proma/INBOX.md')).replace('#### Answer\n<!-- answer below this line -->\n\n### IN-005', '#### Answer\n<!-- answer below this line -->\nYes.\n\n### IN-005');
  writeFileSync(join(dir, 'proma/INBOX.md'), inbox);
  const state = readLf(join(dir, 'proma/STATE.md')).replace('state: clean', 'state: mid-edit').replace('current_task: TASK-004', 'current_task: none');
  writeFileSync(join(dir, 'proma/STATE.md'), state);
  ctx = await runHook(['session-start'], dir, { today: '2026-12-02' });
  const text = claudeContext(ctx.stdout);
  assert.match(text, /^ProMa: no current task\. /);
  assert.match(text, /1 INBOX answer to apply/);
  assert.match(text, /Handoff is mid-edit \(task TASK-004\): ask the human before resuming\./);
  assert.ok(text.length <= MAX_CONTEXT_CHARS);
  cleanup();
});

test('context is clipped to 400 characters and values that are not valid ids print unknown', () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  const long = 'X'.repeat(500);
  const state = readLf(join(dir, 'proma/STATE.md')).replace('current_task: TASK-004', `current_task: ${long}\u0007‮`).replace('state: clean', 'state: mid-edit');
  writeFileSync(join(dir, 'proma/STATE.md'), state);
  const text = buildContext(dir, '2026-12-09');
  assert.ok(text.length <= MAX_CONTEXT_CHARS, `${text.length}`);
  assert.doesNotMatch(text, /[^\x20-\x7e—]/);
  assert.match(text, /^ProMa: current task unknown./);
  assert.doesNotMatch(text, /XXX/);
  cleanup();
});

test('corrupt STATE: exit 0 with a generic message only', async () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  for (const junk of ['', '# no frontmatter at all\n', '---\nbroken: [\n', '---\ncurrent_task: TASK-004\n', '\u0000\u0001garbage']) {
    writeFileSync(join(dir, 'proma/STATE.md'), junk);
    const { code, stdout, stderr } = await runHook(['session-start'], dir);
    assert.equal(code, 0);
    const text = claudeContext(stdout);
    assert.match(text, /^ProMa: proma\/ exists but STATE\.md is missing or unreadable/);
    assert.ok(text.length <= MAX_CONTEXT_CHARS);
    assert.equal(stderr, '');
  }
  cleanup();
});

test('STATE.md that is a directory or missing, and a corrupt INBOX, never fail the hook', async () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  rmSync(join(dir, 'proma/STATE.md'));
  mkdirSync(join(dir, 'proma/STATE.md'));
  let r = await runHook(['session-start'], dir);
  assert.equal(r.code, 0);
  assert.match(claudeContext(r.stdout), /STATE\.md is missing or unreadable/);
  rmSync(join(dir, 'proma/STATE.md'), { recursive: true });
  r = await runHook(['session-start'], dir);
  assert.equal(r.code, 0);
  assert.match(claudeContext(r.stdout), /STATE\.md is missing/);
  cleanup();
  const ok = tempCopy(fixture('v2-valid'));
  writeFileSync(join(ok.dir, 'proma/INBOX.md'), '### broken heading\n- status: open\n');
  r = await runHook(['session-start'], ok.dir);
  assert.equal(r.code, 0);
  assert.match(claudeContext(r.stdout), /^ProMa: current task TASK-004/);
  ok.cleanup();
});

test('an unexpected failure is reported on stderr and still exits 0', async () => {
  const ctx = makeIo(fixture('v2-valid'));
  ctx.io.stdout = () => { throw new Error('stdout closed'); };
  assert.equal(await hook.run(['session-start'], ctx.io), 0);
  assert.match(ctx.err.join(''), /stdout closed/);
});

test('a missing or unknown subcommand is a usage error (2)', async () => {
  const a = await runHook([], fixture('v2-valid'));
  assert.equal(a.code, 2);
  assert.match(a.stderr, /usage: proma hook session-start/);
  assert.equal((await runHook(['session-end'], fixture('v2-valid'))).code, 2);
});

test('formatOutput shapes', () => {
  assert.equal(formatOutput('text', 'hi'), 'hi');
  assert.deepEqual(JSON.parse(formatOutput('agy', 'hi')), { injectSteps: [{ systemMessage: { systemMessage: 'hi' } }] });
  assert.deepEqual(JSON.parse(formatOutput('claude', 'hi')), { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: 'hi' } });
  assert.deepEqual(JSON.parse(formatOutput(undefined, 'hi')).hookSpecificOutput.additionalContext, 'hi');
});

test('readStdin: collects data until end, returns empty for a TTY or missing stream, gives up on a silent pipe', async () => {
  const done = new PassThrough();
  setImmediate(() => { done.write('{"cwd":'); done.end('"/x"}'); });
  assert.equal(await readStdin(done, 1000), '{"cwd":"/x"}');
  assert.equal(await readStdin(null, 50), '');
  assert.equal(await readStdin({ isTTY: true }, 50), '');
  const silent = new PassThrough();
  const started = Date.now();
  assert.equal(await readStdin(silent, 50), '');
  assert.ok(Date.now() - started < 1000);
  const big = new PassThrough();
  setImmediate(() => big.write(Buffer.alloc(1_100_000, 97)));
  assert.equal((await readStdin(big, 2000)).length, 1_100_000, 'oversized input stops reading at the cap');
});

// ---- real child processes --------------------------------------------------
const hookUrl = pathToFileURL(join(REPO, 'cli', 'commands', 'hook.mjs')).href;
const SCRIPT = `import hook from ${JSON.stringify(hookUrl)};
process.exitCode = await hook.run(process.argv.slice(1), {
  cwd: process.cwd(), env: process.env,
  stdout: (s) => process.stdout.write(s), stderr: (s) => process.stderr.write(s),
});`;

function child(cwd, args, { keepStdinOpen = false, input = null, env = {} } = {}) {
  return new Promise((resolve, reject) => {
    const started = process.hrtime.bigint();
    const proc = spawn(process.execPath, ['--input-type=module', '-e', SCRIPT, ...args], {
      cwd, env: { ...process.env, PROMA_TODAY: '2026-12-09', ...env }, stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const guard = setTimeout(() => { proc.kill('SIGKILL'); reject(new Error('hook child hung')); }, 5000);
    proc.stdout.on('data', (d) => { stdout += d; });
    proc.stderr.on('data', (d) => { stderr += d; });
    proc.on('close', (code) => {
      clearTimeout(guard);
      resolve({ code, stdout, stderr, ms: Number(process.hrtime.bigint() - started) / 1e6 });
    });
    if (input !== null) proc.stdin.write(input);
    if (!keepStdinOpen) proc.stdin.end();
  });
}

test('child process: a stdin pipe that never closes does not hang the hook', async () => {
  const r = await child(fixture('v2-valid'), ['session-start'], { keepStdinOpen: true });
  assert.equal(r.code, 0);
  assert.match(claudeContext(r.stdout), /^ProMa: current task TASK-004/);
  assert.ok(r.ms < 2000, `took ${r.ms} ms`);
});

test('child process: stdin JSON with a workspace path and a quick close', async () => {
  const { dir, cleanup } = tempDir();
  const r = await child(dir, ['session-start', '--format', 'agy'], { input: JSON.stringify({ workspace_path: fixture('v2-valid') }) });
  assert.equal(r.code, 0);
  assert.match(JSON.parse(r.stdout).injectSteps[0].systemMessage.systemMessage, /TASK-004/);
  cleanup();
});

test('child process: no proma/ prints nothing; corrupt STATE exits 0', async () => {
  const none = tempDir();
  const a = await child(none.dir, ['session-start']);
  assert.equal(a.code, 0);
  assert.equal(a.stdout, '');
  none.cleanup();
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  writeFileSync(join(dir, 'proma/STATE.md'), '---\nnot closed');
  const b = await child(dir, ['session-start']);
  assert.equal(b.code, 0);
  assert.match(claudeContext(b.stdout), /STATE\.md is missing or unreadable/);
  cleanup();
});

// Bare `node` startup on the same machine, best of n: the yardstick for the hook's own cost.
function nodeBaselineMs(n = 5) {
  const runs = [];
  for (let i = 0; i < n; i += 1) {
    const t = performance.now();
    spawnSync(process.execPath, ['-e', '0']);
    runs.push(performance.now() - t);
  }
  return Math.min(...runs);
}

test('child process: the hook adds well under 300 ms on top of bare node startup', async () => {
  await child(fixture('v2-valid'), ['session-start']); // warm the file cache
  const runs = [];
  for (let i = 0; i < 5; i += 1) runs.push((await child(fixture('v2-valid'), ['session-start'])).ms);
  const best = Math.min(...runs);
  const baseline = nodeBaselineMs();
  console.log(`# hook best ${best.toFixed(0)} ms vs bare node ${baseline.toFixed(0)} ms`);
  assert.ok(best - baseline < 300, `hook overhead was ${(best - baseline).toFixed(0)} ms`);
});
