// Local-only: migrate COPIES of real v1 projects. Skipped unless
// PROMA_REAL_FIXTURES=<dir> is set; every subdirectory holding a `proma/`
// folder is copied to a temp dir first (the originals are never touched).
// Failures report shapes and counts only, never project content.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, readdirSync, rmSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { proma, missingItems, listFiles, readFile } from './migrate-support.mjs';
import { loadProject, allRecords } from '../../cli/lib/project.mjs';
import { checkProject } from '../../cli/lib/check/index.mjs';
import { treeDigest } from '../../cli/lib/migrate/apply.mjs';

const dir = process.env.PROMA_REAL_FIXTURES;
const skip = dir ? false : 'set PROMA_REAL_FIXTURES=<dir with project copies> to run';

const shape = (s) => s.replace(/[A-Za-z]/g, 'a').replace(/\d/g, '9').slice(0, 60);
const projects = dir && existsSync(dir)
  ? readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && existsSync(join(dir, e.name, 'proma'))).map((e) => e.name)
  : [];

/** v1 record headings per kind, counted straight from the files. */
function v1Counts(root) {
  const count = (rel, re) => (existsSync(join(root, rel)) ? (readFile(root, rel).match(re) ?? []).length : 0);
  const files = listFiles(join(root, 'proma')).filter((f) => f.endsWith('.md')).map((f) => `proma/${f}`);
  const heading = (prefix) => files.filter((f) => !/TODO|PROGRESS/.test(f)).reduce((n, f) => n + count(f, new RegExp(`^### ${prefix}-\\d+`, 'gm')), 0);
  return { epics: heading('EPIC'), tasks: heading('TASK'), ins: heading('IN') };
}

test('PROMA_REAL_FIXTURES is set to a directory that holds projects', { skip }, () => {
  assert.ok(projects.length > 0, 'no subdirectory with a proma/ folder');
});

for (const name of projects) {
  test(`real project copy "${name}": dry run, --write, check, lossless, idempotent`, { skip }, async (t) => {
    const work = mkdtempSync(join(tmpdir(), 'proma-real-'));
    const original = mkdtempSync(join(tmpdir(), 'proma-real-orig-'));
    try {
      cpSync(join(dir, name), work, { recursive: true });
      cpSync(join(dir, name), original, { recursive: true });
      const before = v1Counts(work);
      const started = Date.now();
      const dry = await proma(['migrate'], work);
      assert.equal(dry.code, 0, dry.err);
      const preWrite = JSON.stringify([...treeDigest(join(work, 'proma'))]);
      const wrote = await proma(['migrate', '--write'], work);
      const ms = Date.now() - started;
      assert.equal(wrote.code, 0, shape(wrote.out + wrote.err));
      const model = loadProject(work);
      const check = checkProject(model);
      assert.equal(check.errors, 0, check.findings.filter((f) => f.severity === 'error').map((f) => `${f.rule} ${f.file}:${f.line}`).join('\n'));
      const missing = missingItems(original, work);
      assert.equal(missing.length, 0, `${missing.length} v1 items missing: ${missing.slice(0, 10).map((m) => shape(m)).join(' | ')}`);
      const digest = (d) => JSON.stringify([...treeDigest(join(d, 'proma'))]);
      const snapshot = digest(work);
      assert.match((await proma(['migrate', '--write'], work)).out, /already protocol 2\.x/);
      assert.equal(digest(work), snapshot);
      const backup = readdirSync(join(work, 'proma')).find((n) => n.startsWith('.v1-backup-'));
      assert.equal(JSON.stringify([...treeDigest(join(work, 'proma', backup))]), preWrite);
      const records = allRecords(model);
      const after = (type) => records.filter((r) => r.type === type).length;
      const report = readFile(work, 'proma/MIGRATION-REPORT.md');
      const section = (title) => (report.split(`## ${title}`)[1] ?? '').split('\n## ')[0].split('\n').filter((l) => l.startsWith('- ') && !l.startsWith('- none')).length;
      t.diagnostic(JSON.stringify({
        project: name, v1: before,
        v2: { epics: after('epic'), tasks: after('task'), ins: after('in'), adrs: after('adr') },
        notes: section('Moved to note'), unmigrated: section('Unmigrated (kept verbatim under ## Unmigrated)'),
        checkErrors: check.errors, checkWarnings: check.warnings, ms, lossless: missing.length === 0,
      }));
    } finally {
      rmSync(work, { recursive: true, force: true });
      rmSync(original, { recursive: true, force: true });
    }
  });
}
