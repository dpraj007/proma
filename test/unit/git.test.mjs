import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { writeFileSync, mkdirSync } from 'node:fs';
import { isRepo, currentBranch, defaultBranch, porcelain, gitAvailable } from '../../cli/lib/git.mjs';
import { tempDir } from './_helpers.mjs';

const g = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, stdio: 'pipe' });

function repo(branch = 'main') {
  const t = tempDir();
  g(t.dir, 'init', '-q', '-b', branch);
  mkdirSync(join(t.dir, 'proma'));
  writeFileSync(join(t.dir, 'proma', 'a.md'), 'x\n');
  writeFileSync(join(t.dir, 'README.md'), 'r\n');
  g(t.dir, 'add', '-A');
  g(t.dir, 'commit', '-q', '-m', 'init');
  return t;
}

test('git is available in the test environment', () => {
  assert.equal(gitAvailable(), true);
});

test('isRepo is false outside a repo and for a missing directory, true inside', () => {
  const plain = tempDir();
  const r = repo();
  try {
    assert.equal(isRepo(r.dir), true);
    assert.equal(isRepo(join(r.dir, 'proma')), true);
    assert.equal(isRepo(join(plain.dir, 'does-not-exist')), false);
    assert.equal(isRepo(plain.dir), false);
  } finally {
    plain.cleanup();
    r.cleanup();
  }
});

test('currentBranch returns the branch, null outside a repo or on a detached HEAD', () => {
  const r = repo('main');
  const plain = tempDir();
  try {
    assert.equal(currentBranch(r.dir), 'main');
    assert.equal(currentBranch(plain.dir), null);
    g(r.dir, 'checkout', '-q', '-b', 'feat/x');
    assert.equal(currentBranch(r.dir), 'feat/x');
    g(r.dir, 'checkout', '-q', '--detach');
    assert.equal(currentBranch(r.dir), null);
  } finally {
    r.cleanup();
    plain.cleanup();
  }
});

test('currentBranch works in a repository without commits', () => {
  const t = tempDir();
  try {
    g(t.dir, 'init', '-q', '-b', 'trunk');
    assert.equal(currentBranch(t.dir), 'trunk');
    assert.equal(defaultBranch(t.dir), null);
  } finally {
    t.cleanup();
  }
});

test('defaultBranch prefers origin/HEAD, then main, then master', () => {
  const r = repo('master');
  try {
    assert.equal(defaultBranch(r.dir), 'master');
    g(r.dir, 'branch', 'main');
    assert.equal(defaultBranch(r.dir), 'main');
    g(r.dir, 'update-ref', 'refs/remotes/origin/develop', 'HEAD');
    g(r.dir, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/develop');
    assert.equal(defaultBranch(r.dir), 'develop');
  } finally {
    r.cleanup();
  }
});

test('defaultBranch is null outside a repo', () => {
  const plain = tempDir();
  try {
    assert.equal(defaultBranch(plain.dir), null);
  } finally {
    plain.cleanup();
  }
});

test('porcelain lists changes for a pathspec, [] when clean, null outside a repo', () => {
  const r = repo();
  const plain = tempDir();
  try {
    assert.deepEqual(porcelain(r.dir, 'proma/'), []);
    writeFileSync(join(r.dir, 'proma', 'a.md'), 'changed\n');
    writeFileSync(join(r.dir, 'README.md'), 'changed\n');
    assert.deepEqual(porcelain(r.dir, 'proma/'), [' M proma/a.md']);
    assert.equal(porcelain(r.dir).length, 2);
    writeFileSync(join(r.dir, 'proma', 'new.md'), 'n\n');
    assert.deepEqual(porcelain(r.dir, 'proma/'), [' M proma/a.md', '?? proma/new.md']);
    assert.equal(porcelain(plain.dir, 'proma/'), null);
  } finally {
    r.cleanup();
    plain.cleanup();
  }
});

test('nothing throws when the git executable is missing', () => {
  const saved = process.env.PATH;
  const r = repo();
  try {
    process.env.PATH = '';
    process.env.Path = '';
    assert.equal(isRepo(r.dir), false);
    assert.equal(currentBranch(r.dir), null);
    assert.equal(defaultBranch(r.dir), null);
    assert.equal(porcelain(r.dir, 'proma/'), null);
    assert.equal(gitAvailable(), false);
  } finally {
    process.env.PATH = saved;
    process.env.Path = saved;
    r.cleanup();
  }
});
