import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { main } from '../../cli/proma.mjs';
import { REPO } from './_helpers.mjs';

const pkg = JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8'));
const capture = () => {
  const buf = { out: '', err: '' };
  return { buf, io: { out: (s) => { buf.out += s; }, err: (s) => { buf.err += s; } } };
};

test('package.json meets the foundation contract', () => {
  assert.equal(pkg.name, 'proma-cli');
  assert.equal(pkg.version, '2.0.0-alpha.0');
  assert.equal(pkg.type, 'module');
  assert.deepEqual(pkg.bin, { proma: 'cli/proma.mjs' });
  assert.equal(pkg.engines.node, '>=18');
  assert.ok(pkg.scripts.test);
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.devDependencies, undefined);
});

test('main --version prints the package version', () => {
  const { buf, io } = capture();
  assert.equal(main(['--version'], io), 0);
  assert.equal(buf.out, `${pkg.version}\n`);
  assert.equal(main(['-v'], capture().io), 0);
});

test('main --help and no arguments print usage', () => {
  for (const argv of [['--help'], ['-h'], []]) {
    const { buf, io } = capture();
    assert.equal(main(argv, io), 0);
    assert.match(buf.out, /^proma - ProMa 2\.0/);
  }
});

test('main rejects unknown commands with exit 2', () => {
  const { buf, io } = capture();
  assert.equal(main(['frobnicate'], io), 2);
  assert.match(buf.err, /not implemented yet/);
});

test('the script runs as a real process', () => {
  const r = spawnSync(process.execPath, [join(REPO, 'cli', 'proma.mjs'), '--version'], { encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.equal(r.stdout.trim(), pkg.version);
  const bad = spawnSync(process.execPath, [join(REPO, 'cli', 'proma.mjs'), 'nope'], { encoding: 'utf8' });
  assert.equal(bad.status, 2);
});
