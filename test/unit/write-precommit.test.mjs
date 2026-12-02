// Finding 10b: the pre-commit hook never auto-installs anything.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import init from '../../cli/commands/init.mjs';
import uninstall from '../../cli/commands/uninstall.mjs';
import { HOOK_CONTENT, LEGACY_HOOK_CONTENT, isInstalledHook } from '../../cli/lib/precommit.mjs';
import { tempDir, writeTree } from './_helpers.mjs';

const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
const run = (cmd, args, dir) => cmd.run(args, { cwd: dir, env: { PROMA_TODAY: '2026-12-02' }, stdout: () => {}, stderr: () => {} });
/** A native path to a POSIX sh, or null when there is none (the hook test is then skipped). */
function findSh() {
  for (const script of ['cygpath -w "$(command -v sh)"', 'command -v sh']) {
    const r = spawnSync('sh', ['-c', script], { encoding: 'utf8' });
    const path = r.status === 0 ? r.stdout.trim() : '';
    if (path && spawnSync(path, ['-c', 'exit 0']).status === 0) return path;
  }
  return null;
}
const SH = findSh();

test('the hook never uses npx -y and pins the exact package version', () => {
  assert.doesNotMatch(HOOK_CONTENT, /npx -y|--yes/);
  assert.match(HOOK_CONTENT, new RegExp(`npx --no-install proma-cli@${pkg.version.replaceAll('.', '\.')} `));
  assert.ok(HOOK_CONTENT.indexOf('command -v proma') < HOOK_CONTENT.indexOf('node_modules/.bin/proma'));
  assert.ok(HOOK_CONTENT.indexOf('node_modules/.bin/proma') < HOOK_CONTENT.indexOf('--no-install'));
});

test('uninstall recognizes the current and the legacy hook content, and only those', () => {
  assert.equal(isInstalledHook(HOOK_CONTENT), true);
  assert.equal(isInstalledHook(LEGACY_HOOK_CONTENT), true);
  assert.equal(isInstalledHook(`${HOOK_CONTENT}echo mine\n`), false);
});

for (const [label, content] of [['current', HOOK_CONTENT], ['legacy', LEGACY_HOOK_CONTENT]]) {
  test(`uninstall removes a ${label} init-installed hook and keeps an edited one`, async () => {
    const { dir, cleanup } = tempDir();
    try {
      writeTree(dir, { '.git/hooks/pre-commit': content });
      await run(uninstall, [], dir);
      assert.throws(() => readFileSync(join(dir, '.git/hooks/pre-commit')));
      writeTree(dir, { '.git/hooks/pre-commit': `${content}echo mine\n` });
      await run(uninstall, [], dir);
      assert.equal(readFileSync(join(dir, '.git/hooks/pre-commit'), 'utf8'), `${content}echo mine\n`);
    } finally { cleanup(); }
  });
}

test('init installs the new hook', async () => {
  const { dir, cleanup } = tempDir();
  try {
    mkdirSync(join(dir, '.git'));
    await run(init, ['App', '--pre-commit'], dir);
    assert.equal(readFileSync(join(dir, '.git/hooks/pre-commit'), 'utf8'), HOOK_CONTENT);
  } finally { cleanup(); }
});

/** Run the hook with PATH limited to `bin` (the only commands it can find are the fakes placed there). */
function runHook(dir, bin) {
  const file = join(dir, 'hook.sh');
  writeFileSync(file, HOOK_CONTENT);
  return spawnSync(SH, [file], { cwd: dir, env: { PATH: bin }, encoding: 'utf8' });
}
const fake = (path, code, marker) => {
  writeFileSync(path, `#!/bin/sh\necho ${marker}\nexit ${code}\n`);
  chmodSync(path, 0o755);
};

test('hook behaviour: PATH proma, then node_modules, else a warning and exit 0 (never installs)', { skip: SH === null }, () => {
  const { dir, cleanup } = tempDir();
  try {
    const bin = join(dir, 'bin');
    mkdirSync(bin);
    const none = runHook(dir, bin);
    assert.equal(none.status, 0, none.stderr);
    assert.match(none.stderr, /pre-commit check skipped/);
    mkdirSync(join(dir, 'node_modules', '.bin'), { recursive: true });
    fake(join(dir, 'node_modules', '.bin', 'proma'), 3, 'local');
    const local = runHook(dir, bin);
    assert.equal(local.status, 1);
    assert.match(local.stdout, /local/);
    fake(join(bin, 'proma'), 0, 'path');
    const onPath = runHook(dir, bin);
    assert.equal(onPath.status, 0);
    assert.match(onPath.stdout, /path/);
  } finally { cleanup(); }
});
