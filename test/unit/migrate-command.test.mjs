// The `proma migrate` command: arguments, exit codes, backups, write safety.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { makeV1, V1_BASE, proma, listFiles, readFile } from './migrate-support.mjs';
import { tempDir } from './_helpers.mjs';
import { chooseBackupDir, backupTree, treeDigest, applyMigration } from '../../cli/lib/migrate/apply.mjs';
import { planMigration } from '../../cli/lib/migrate/index.mjs';
import { PromaError } from '../../cli/lib/errors.mjs';

const cleanups = [];
after(() => cleanups.forEach((c) => c()));
const project = (overrides) => {
  const v1 = makeV1(overrides);
  cleanups.push(v1.cleanup);
  return v1.dir;
};
const snapshot = (dir) => JSON.stringify(listFiles(dir).map((f) => [f, readFile(dir, f)]));

test('migrate --help prints the usage', async () => {
  const tmp = tempDir();
  cleanups.push(tmp.cleanup);
  const r = await proma(['migrate', '--help'], tmp.dir);
  assert.equal(r.code, 0);
  assert.match(r.out, /Usage: proma migrate \[--dry-run \| --write\]/);
});

test('argument errors exit 2 and change nothing', async () => {
  const dir = project({});
  const before = snapshot(dir);
  for (const args of [['migrate', '--bogus'], ['migrate', '--dry-run', '--write'], ['migrate', 'extra'], ['migrate', '--root'], ['migrate', '--agent', 'Not An Agent']]) {
    const r = await proma(args, dir);
    assert.equal(r.code, 2, args.join(' '));
    assert.match(r.err, /proma migrate:/);
  }
  assert.equal(snapshot(dir), before);
});

test('a directory without proma/ or without STATE.md exits 1', async () => {
  const empty = tempDir();
  cleanups.push(empty.cleanup);
  assert.equal((await proma(['migrate'], empty.dir)).code, 1);
  mkdirSync(join(empty.dir, 'proma'));
  const r = await proma(['migrate'], empty.dir);
  assert.equal(r.code, 1);
  assert.match(r.err, /no proma\/STATE\.md/);
});

test('an unrecognisable or newer project exits 1 without changes', async () => {
  const odd = project({ 'proma/STATE.md': '# nothing here\n', 'proma/ROADMAP.md': null, 'proma/BACKLOG.md': null, 'proma/INBOX.md': null });
  const before = snapshot(odd);
  const r = await proma(['migrate', '--write'], odd);
  assert.equal(r.code, 1);
  assert.match(r.err, /not recognisable as protocol 1\.x or 2\.x/);
  const newer = project({ 'proma/STATE.md': '---\nprotocol: 3.1\n---\n# S\n' });
  const r2 = await proma(['migrate'], newer);
  assert.equal(r2.code, 1);
  assert.match(r2.err, /newer than this tool/);
  assert.equal(snapshot(odd), before);
});

test('--root points at another directory; --agent is used for the LOG summary and STATE', async () => {
  const dir = project({});
  const other = tempDir();
  cleanups.push(other.cleanup);
  const r = await proma(['migrate', '--write', '--root', dir, '--agent', 'claude-code/opus-5.5'], other.dir);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(readFile(dir, 'proma/STATE.md'), /last_agent: claude-code\/opus-5\.5/);
  assert.match(readFile(dir, 'proma/LOG.md'), /\[claude-code\/opus-5\.5\] - migrated — migrated from protocol/);
  const r2 = await proma(['migrate', '--write'], dir, { PROMA_AGENT: 'codex/gpt-5.5' });
  assert.match(r2.out, /already protocol 2\.x/);
});

test('--write prints the backup, the findings and never creates a git repository or commit', async () => {
  const dir = project({});
  const r = await proma(['migrate', '--write'], dir);
  assert.equal(r.code, 0);
  assert.match(r.out, /backup: proma\/\.v1-backup-2026-12-02 \(\d+ files, verified\)/);
  assert.match(r.out, /proma check: 0 error\(s\), 0 warning\(s\)/);
  assert.match(r.out, /Nothing was committed/);
  assert.equal(existsSync(join(dir, '.git')), false);
});

test('--write keeps both backup folders out of git; a second run adds nothing', async () => {
  const dir = project({});
  writeFileSync(join(dir, '.gitignore'), 'node_modules/\n');
  assert.equal((await proma(['migrate', '--write'], dir)).code, 0);
  const lines = readFile(dir, '.gitignore').split('\n');
  assert.deepEqual(lines, ['node_modules/', 'proma/.backup/', 'proma/.v1-backup-*/', '']);
  const plan = planMigration(dir, { today: '2026-12-02', agent: 'x', env: {}, mode: 'write' });
  assert.equal(plan.alreadyV2, true);
});

test('--write leaves an existing equivalent ignore line alone', async () => {
  const dir = project({});
  writeFileSync(join(dir, '.gitignore'), '/proma/.backup\nproma/.v1-backup-*/\n');
  assert.equal((await proma(['migrate', '--write'], dir)).code, 0);
  assert.equal(readFile(dir, '.gitignore'), '/proma/.backup\nproma/.v1-backup-*/\n');
});

test('a taken backup directory gets a numeric suffix; the new backup is verified', async () => {
  const dir = project({});
  mkdirSync(join(dir, 'proma', '.v1-backup-2026-12-02'));
  writeFileSync(join(dir, 'proma', '.v1-backup-2026-12-02', 'old.txt'), 'earlier backup');
  const r = await proma(['migrate', '--write'], dir);
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /\.v1-backup-2026-12-02-2 /);
  assert.equal(readFile(dir, 'proma/.v1-backup-2026-12-02/old.txt'), 'earlier backup');
  assert.equal(existsSync(join(dir, 'proma', '.v1-backup-2026-12-02-2', 'STATE.md')), true);
  assert.equal(existsSync(join(dir, 'proma', '.v1-backup-2026-12-02-2', '.v1-backup-2026-12-02')), false);
});

test('when no backup directory name is free, nothing is touched and the exit code is 1', async () => {
  const dir = project({});
  mkdirSync(join(dir, 'proma', '.v1-backup-2026-12-02'));
  for (let n = 2; n <= 99; n += 1) mkdirSync(join(dir, 'proma', `.v1-backup-2026-12-02-${n}`));
  const before = snapshot(dir);
  const r = await proma(['migrate', '--write'], dir);
  assert.equal(r.code, 1);
  assert.match(r.err, /no free backup directory name/);
  assert.equal(snapshot(dir), before);
});

test('backupTree aborts when its target exists; chooseBackupDir skips taken names', () => {
  const dir = project({});
  mkdirSync(join(dir, 'proma', '.v1-backup-x'));
  assert.throws(() => backupTree(dir, 'proma/.v1-backup-x'), (e) => e instanceof PromaError && e.code === 'E_MIGRATE' && /nothing was changed/.test(e.message));
  assert.equal(chooseBackupDir(dir, 'x'), 'proma/.v1-backup-x-2');
  assert.equal(chooseBackupDir(dir, 'y'), 'proma/.v1-backup-y');
});

test('treeDigest skips backup directories and hashes content', () => {
  const dir = project({});
  mkdirSync(join(dir, 'proma', '.v1-backup-z'));
  writeFileSync(join(dir, 'proma', '.v1-backup-z', 'a.md'), 'x');
  const d = treeDigest(join(dir, 'proma'));
  assert.deepEqual([...d.keys()].sort(), ['BACKLOG.md', 'INBOX.md', 'ROADMAP.md', 'STATE.md']);
  assert.match([...d.values()][0], /^[0-9a-f]{64}$/);
});

test('a dry run on a project with an old MIGRATION-REPORT.md overwrites only that file', async () => {
  const dir = project({ 'proma/MIGRATION-REPORT.md': 'stale\n' });
  const r = await proma(['migrate', '--dry-run'], dir);
  assert.equal(r.code, 0);
  assert.match(readFile(dir, 'proma/MIGRATION-REPORT.md'), /^# MIGRATION REPORT/);
  assert.match(readFile(dir, 'proma/MIGRATION-REPORT.md'), /dry run/);
});

test('--write after a dry run produces a report that says the backup was made', async () => {
  const dir = project({});
  await proma(['migrate'], dir);
  await proma(['migrate', '--write'], dir);
  assert.match(readFile(dir, 'proma/MIGRATION-REPORT.md'), /copied to proma\/\.v1-backup-<date>/);
  assert.equal(readdirSync(join(dir, 'proma')).filter((n) => n.startsWith('.v1-backup-')).length, 1);
});

test('applyMigration refreshes stale views and returns the check result', async () => {
  const dir = project({});
  const plan = planMigration(dir, { today: '2026-12-02', mode: 'write' });
  const stale = plan.changes.map((c) => (c.path === 'proma/TODO.md' ? { ...c, content: 'stale\n' } : c));
  const out = applyMigration(dir, { ...plan, changes: stale }, '2026-12-02');
  assert.equal(out.check.errors, 0);
  assert.equal(out.check.warnings, 0);
  assert.match(readFile(dir, 'proma/TODO.md'), /DERIVED VIEW/);
  assert.equal(out.backup.dir, 'proma/.v1-backup-2026-12-02');
});

test('planMigration on a v2 project reports alreadyV2 and on a non-project throws E_MIGRATE', () => {
  const dir = project({ 'proma/STATE.md': '---\nprotocol: 2.0\n---\n# S\n' });
  assert.deepEqual(planMigration(dir, { today: '2026-12-02' }).changes, []);
  const empty = tempDir();
  cleanups.push(empty.cleanup);
  assert.throws(() => planMigration(empty.dir, { today: '2026-12-02' }), (e) => e.code === 'E_MIGRATE');
});

test('a failed write names the backup to restore from', () => {
  const dir = project({});
  const plan = { changes: [{ path: 'proma/a', content: 'x' }, { path: 'proma/a/b', content: 'y' }] };
  assert.throws(() => applyMigration(dir, plan, '2026-12-02'), (e) => e.code === 'E_WRITE' && /backed up to proma\/\.v1-backup-2026-12-02/.test(e.message) && e.details.backup === 'proma/.v1-backup-2026-12-02');
  assert.equal(existsSync(join(dir, 'proma', '.v1-backup-2026-12-02', 'STATE.md')), true);
});

test('the report warns about replaced views and mixed line endings', async () => {
  const dir = project({ 'proma/TODO.md': '# TODO\n', 'proma/BACKLOG.md': V1_BASE['proma/BACKLOG.md'].replace('\n', '\r\n') });
  const r = await proma(['migrate'], dir);
  assert.equal(r.code, 0);
  const report = readFile(dir, 'proma/MIGRATION-REPORT.md');
  assert.match(report, /TODO\.md: derived view re-rendered/);
  assert.match(report, /survives only in the backup directory/);
  assert.match(report, /backlog: mixed line endings were normalised/);
});
