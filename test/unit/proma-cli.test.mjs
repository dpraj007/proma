import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { main, COMMANDS, loadCommand } from '../../cli/proma.mjs';
import { REPO, tempDir } from './_helpers.mjs';

const pkg = JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8'));
const capture = (cwd = REPO) => {
  const buf = { out: '', err: '' };
  const io = { cwd, env: {}, stdout: (s) => { buf.out += s; }, stderr: (s) => { buf.err += s; } };
  return { buf, io };
};

test('package.json meets the foundation contract', () => {
  assert.equal(pkg.name, 'proma-cli');
  assert.equal(pkg.type, 'module');
  assert.deepEqual(pkg.bin, { proma: 'cli/proma.mjs' });
  assert.equal(pkg.engines.node, '>=18');
  assert.ok(pkg.scripts.test);
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.devDependencies, undefined);
});

test('main --version prints the package version', async () => {
  const { buf, io } = capture();
  assert.equal(await main(['--version'], io), 0);
  assert.equal(buf.out, `${pkg.version}\n`);
  assert.equal(await main(['-v'], capture().io), 0);
});

test('main --help and no arguments list every registered command', async () => {
  for (const argv of [['--help'], ['-h'], [], ['help']]) {
    const { buf, io } = capture();
    assert.equal(await main(argv, io), 0);
    assert.match(buf.out, /^proma - ProMa 2\.0/);
    for (const name of Object.keys(COMMANDS)) assert.match(buf.out, new RegExp(`\\b${name}\\b`));
  }
});

test('main rejects unknown commands with exit 2', async () => {
  const { buf, io } = capture();
  assert.equal(await main(['frobnicate'], io), 2);
  assert.match(buf.err, /unknown command "frobnicate"/);
});

test('every registered command has a module with the command shape', async () => {
  for (const [name, summary] of Object.entries(COMMANDS)) {
    const cmd = await loadCommand(name);
    assert.ok(cmd, `cli/commands/${name}.mjs is missing`);
    assert.equal(cmd.name, name);
    assert.equal(cmd.summary, summary, `${name}: summary differs from the COMMANDS table`);
    assert.equal(typeof cmd.run, 'function', name);
    assert.match(cmd.usage, new RegExp(`proma ${name}`), name);
  }
});

test('<command> --help prints the command usage', async () => {
  const { buf, io } = capture();
  assert.equal(await main(['render', '--help'], io), 0);
  assert.match(buf.out, /proma render/);
});

test('an unexpected failure becomes exit 2 with a message, never a stack', async () => {
  const { dir, cleanup } = tempDir();
  try {
    mkdirSync(join(dir, 'proma'), { recursive: true });
    writeFileSync(join(dir, 'proma', 'STATE.md'), '---\nprotocol: 2.0\n---\n');
    const { buf, io } = capture(dir);
    const code = await main(['render'], { ...io, stdout: () => { throw new Error('stdout closed'); } });
    assert.equal(code, 2);
    assert.match(buf.err, /^proma render: stdout closed\n$/);
    assert.doesNotMatch(buf.err, /\n\s+at /);
  } finally {
    cleanup();
  }
});

test('a write the project refuses is exit 1, not an internal error', async () => {
  const { dir, cleanup } = tempDir();
  try {
    mkdirSync(join(dir, 'proma', 'TODO.md'), { recursive: true }); // a directory where a view belongs
    writeFileSync(join(dir, 'proma', 'STATE.md'), '---\nprotocol: 2.0\n---\n');
    const { buf, io } = capture(dir);
    assert.equal(await main(['render'], io), 1);
    assert.match(buf.err, /^proma render: /);
  } finally {
    cleanup();
  }
});

test('the script runs as a real process', () => {
  const run = (args) => spawnSync(process.execPath, [join(REPO, 'cli', 'proma.mjs'), ...args], { encoding: 'utf8' });
  const ok = run(['--version']);
  assert.equal(ok.status, 0);
  assert.equal(ok.stdout.trim(), pkg.version);
  assert.equal(run(['nope']).status, 2);
});

test('loadCommand: a missing module is null, a broken transitive import is an error', async () => {
  const { dir, cleanup } = tempDir();
  try {
    writeFileSync(join(dir, 'ok.mjs'), 'export default { name: "ok" };\n');
    writeFileSync(join(dir, 'broken.mjs'), "import './absent-helper.mjs';\nexport default {};\n");
    assert.equal((await loadCommand('ok', dir)).name, 'ok');
    assert.equal(await loadCommand('gone', dir), null);
    await assert.rejects(loadCommand('broken', dir), (e) => e.code === 'ERR_MODULE_NOT_FOUND' && /absent-helper/.test(e.message));
  } finally {
    cleanup();
  }
});
