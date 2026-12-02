#!/usr/bin/env node
// Portable test runner: Node 18/20 lack glob support in `node --test` and
// Node 22 rejects a bare directory, so list the files ourselves.
import { readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function collect(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return collect(full);
    return name.endsWith('.test.mjs') ? [full] : [];
  });
}

const args = process.argv.slice(2);
const coverage = args.includes('--coverage');
const files = collect(join(root, 'test', 'unit')).sort();
const nodeArgs = ['--test', ...(coverage ? ['--experimental-test-coverage'] : []), ...files];
const result = spawnSync(process.execPath, nodeArgs, { stdio: 'inherit', cwd: root });
process.exit(result.status ?? 1);
