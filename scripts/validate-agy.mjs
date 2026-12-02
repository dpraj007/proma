#!/usr/bin/env node
// Local-only: run `agy plugin validate <repo>` (non-strict) when the Antigravity
// CLI is installed. Strict mode can never pass while Claude's hooks/hooks.json
// exists (agy warns it is "never loaded"), so only errors count. agy is not on
// CI runners; without it this prints a skip notice and exits 0.
//
// Usage: node scripts/validate-agy.mjs [<plugin dir>]
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const defaultRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const target = resolve(process.argv[2] ?? defaultRoot);

const probe = spawnSync('agy', ['--version'], { encoding: 'utf8' });
if (probe.error) {
  process.stdout.write('validate-agy: skipped, agy is not on PATH\n');
  process.exit(0);
}

const run = spawnSync('agy', ['plugin', 'validate', target], { encoding: 'utf8' });
process.stdout.write(run.stdout ?? '');
process.stderr.write(run.stderr ?? '');
process.exit(run.status ?? 1);
