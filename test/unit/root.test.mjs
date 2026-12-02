// Project root discovery shared by every command (cli/lib/root.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { resolveRoot, findProjectRoot, findEnclosingProject, hasProma } from '../../cli/lib/root.mjs';
import { fixture, tempCopy, tempDir } from './_helpers.mjs';

const deep = (dir) => {
  const sub = join(dir, 'src', 'deep');
  mkdirSync(sub, { recursive: true });
  return sub;
};

test('an explicit root wins and is resolved against cwd', () => {
  const t = tempCopy(fixture('v2-valid'));
  const other = tempDir();
  try {
    assert.equal(resolveRoot({ root: t.dir, cwd: other.dir }), t.dir);
    assert.equal(resolveRoot({ root: '.', cwd: t.dir }), resolve(t.dir));
    assert.equal(resolveRoot({ root: 'sub', cwd: t.dir }), join(t.dir, 'sub'));
    // wins even when cwd sits inside another project
    assert.equal(resolveRoot({ root: other.dir, cwd: deep(t.dir) }), other.dir);
  } finally {
    t.cleanup();
    other.cleanup();
  }
});

test('without a root, walk up from cwd to the nearest proma/STATE.md', () => {
  const t = tempCopy(fixture('v2-valid'));
  try {
    const sub = deep(t.dir);
    assert.equal(resolveRoot({ cwd: sub }), t.dir);
    assert.equal(resolveRoot({ cwd: t.dir }), t.dir);
    assert.equal(resolveRoot({ cwd: join(t.dir, 'proma', 'archive') }), t.dir);
    const inner = join(sub, 'nested');
    mkdirSync(join(inner, 'proma'), { recursive: true });
    writeFileSync(join(inner, 'proma', 'STATE.md'), '---\n---\n');
    assert.equal(resolveRoot({ cwd: join(inner, 'x') }), inner, 'a missing directory is walked through');
    assert.equal(resolveRoot({ cwd: inner }), inner, 'the nearest project wins over the outer one');
    assert.equal(resolveRoot({ cwd: sub }), t.dir);
  } finally {
    t.cleanup();
  }
});

test('a proma/ directory without STATE.md is not a project marker', () => {
  const t = tempDir();
  try {
    mkdirSync(join(t.dir, 'proma'));
    assert.equal(findProjectRoot(t.dir), null);
    assert.equal(hasProma(t.dir), true);
    assert.equal(resolveRoot({ cwd: t.dir }), t.dir, 'falls back to cwd');
  } finally {
    t.cleanup();
  }
});

test('no project anywhere: cwd itself, never an error', () => {
  const t = tempDir();
  try {
    const sub = deep(t.dir);
    assert.equal(findProjectRoot(sub), null);
    assert.equal(resolveRoot({ cwd: sub }), sub);
    assert.equal(hasProma(sub), false);
  } finally {
    t.cleanup();
  }
});

test('findEnclosingProject looks only at ancestors', () => {
  const t = tempCopy(fixture('v2-valid'));
  try {
    const sub = deep(t.dir);
    assert.equal(findEnclosingProject(sub), t.dir);
    assert.equal(findEnclosingProject(t.dir), null, 'the directory itself is not an ancestor');
    assert.equal(findEnclosingProject(join(t.dir, 'proma')), t.dir);
  } finally {
    t.cleanup();
  }
});

test('a missing cwd is a programmer error, not a silent default', () => {
  assert.throws(() => resolveRoot({}), TypeError);
});
