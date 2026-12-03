// The one argument parser every command uses (cli/lib/args.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseArgs } from '../../cli/lib/args.mjs';

const SPEC = { flags: ['--check', '--force'], values: ['--root', '--agent'], aliases: { '-r': '--root', '-f': '--force' } };

test('flags, value options and positionals', () => {
  const p = parseArgs(['--check', '--root', 'x', 'name', '--agent', 'a/b'], { ...SPEC, positionals: { max: 2 } });
  assert.equal(p.ok, true);
  assert.deepEqual([...p.flags], ['--check']);
  assert.deepEqual(p.values, { '--root': 'x', '--agent': 'a/b' });
  assert.deepEqual(p.positionals, ['name']);
});

test('--option=value is the same as --option value', () => {
  const p = parseArgs(['--root=a=b', '--agent', 'x'], SPEC);
  assert.equal(p.values['--root'], 'a=b');
  assert.equal(parseArgs(['--root='], SPEC).ok, false);
  assert.match(parseArgs(['--check=1'], SPEC).error, /--check does not take a value/);
});

test('a value option never swallows a following option', () => {
  const a = parseArgs(['--agent', '--force'], SPEC);
  assert.equal(a.ok, false);
  assert.match(a.error, /option --agent needs a value/);
  assert.match(parseArgs(['--root'], SPEC).error, /--root needs a value/);
  assert.match(parseArgs(['--root', '-f'], SPEC).error, /--root needs a value/);
});

test('short aliases map to the long option', () => {
  const p = parseArgs(['-r', 'dir', '-f'], SPEC);
  assert.deepEqual(p.values, { '--root': 'dir' });
  assert.deepEqual([...p.flags], ['--force']);
});

test('unknown options are errors; a lone dash and -- are not', () => {
  assert.match(parseArgs(['--nope'], SPEC).error, /unknown option --nope/);
  assert.match(parseArgs(['-x'], SPEC).error, /unknown option -x/);
  const p = parseArgs(['-', '--', '--check', '-x'], { ...SPEC, positionals: { max: 5 } });
  assert.equal(p.ok, true);
  assert.deepEqual(p.positionals, ['-', '--check', '-x']);
  assert.equal(p.flags.size, 0);
});

test('positionals are rejected unless the command takes them', () => {
  const none = parseArgs(['stray'], SPEC);
  assert.equal(none.ok, false);
  assert.match(none.error, /unexpected argument stray/);
  assert.equal(parseArgs([], SPEC).ok, true);
  assert.match(parseArgs(['a', 'b', 'c'], { ...SPEC, positionals: { max: 2 } }).error, /unexpected argument c/);
  assert.match(parseArgs([], { ...SPEC, positionals: { min: 1, max: 1 } }).error, /missing argument/);
  assert.equal(parseArgs(['a'], { ...SPEC, positionals: { min: 1, max: 1 } }).ok, true);
  assert.equal(parseArgs(['a', 'b', 'c'], { ...SPEC, positionals: { max: Infinity } }).positionals.length, 3);
});

test('the last occurrence of a value option wins; flags repeat harmlessly', () => {
  const p = parseArgs(['--root', 'a', '--root', 'b', '--check', '--check'], SPEC);
  assert.equal(p.values['--root'], 'b');
  assert.equal(p.flags.size, 1);
});
