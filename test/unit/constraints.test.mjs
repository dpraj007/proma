// Repo rules for cli/: zero runtime dependencies, file and function size limits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, basename } from 'node:path';
import { REPO } from './_helpers.mjs';

const walk = (dir) => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? walk(p) : p.endsWith('.mjs') ? [p] : [];
});
const files = walk(join(REPO, 'cli'));

test('cli has the expected foundation modules', () => {
  const names = files.map((f) => basename(f));
  for (const n of ['spec', 'text', 'frontmatter', 'records', 'project', 'render', 'git', 'fsx', 'clock', 'errors', 'state']) {
    assert.ok(names.includes(`${n}.mjs`), n);
  }
});

test('every cli file imports only node: builtins or relative files', () => {
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    for (const m of src.matchAll(/^\s*(?:import|export)\s[^'"]*?from\s+['"]([^'"]+)['"]/gm)) {
      assert.ok(m[1].startsWith('node:') || m[1].startsWith('./') || m[1].startsWith('../'), `${f}: ${m[1]}`);
    }
    assert.equal(/\brequire\(/.test(src), false, f);
  }
});

test('every cli file is at most 400 lines', () => {
  for (const f of files) {
    const n = readFileSync(f, 'utf8').split('\n').length;
    assert.ok(n <= 400, `${f} has ${n} lines`);
  }
});

test('every top-level function is at most 50 lines', () => {
  for (const f of files) {
    const lines = readFileSync(f, 'utf8').split(/\r?\n/); // tolerate a CRLF checkout (core.autocrlf on Windows)
    lines.forEach((line, i) => {
      if (!/^(export )?(async )?function \w+|^(export )?const \w+ = (async )?\(.*\) => \{$/.test(line)) return;
      const end = lines.findIndex((l, j) => j > i && /^\};?$/.test(l));
      assert.ok(end >= 0 && end - i + 1 <= 50, `${f}:${i + 1} is ${end - i + 1} lines`);
    });
  }
});

test('package.json has no dependency sections', () => {
  const pkg = JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8'));
  for (const k of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
    assert.equal(pkg[k], undefined, k);
  }
});
