// Every command's `usage` is its full help text, and `proma <command> --help` prints it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COMMANDS, main, loadCommand } from '../../cli/proma.mjs';
import { buildHelp } from '../../cli/lib/cli-util.mjs';

const capture = () => {
  const buf = { out: '', err: '' };
  return { buf, io: { cwd: process.cwd(), env: {}, stdout: (s) => { buf.out += s; }, stderr: (s) => { buf.err += s; } } };
};

const loaded = [];
for (const name of Object.keys(COMMANDS)) {
  const cmd = await loadCommand(name);
  if (cmd) loaded.push([name, cmd]);
}

test('the help builder lays out usage, options, exit codes and an example', () => {
  const text = buildHelp({
    synopsis: 'proma x [--a]',
    description: 'Does x.',
    options: [['--a', 'the a option'], ['--longer <v>', 'takes a value']],
    attention: 'x needs attention',
    example: 'proma x --a',
  });
  assert.equal(text, [
    'Usage: proma x [--a]', '', 'Does x.', '', 'Options:',
    '  --a           the a option', '  --longer <v>  takes a value', '  -h, --help    show this help', '',
    'Exit codes:', '  0  success', '  1  x needs attention', '  2  usage error or internal error', '',
    'Example:', '  proma x --a', '',
  ].join('\n'));
});

test('every command that exists is complete: all registered commands but not-yet-built ones load', () => {
  assert.ok(loaded.length >= 10, `only ${loaded.length} commands loaded`);
  const missing = Object.keys(COMMANDS).filter((n) => !loaded.some(([name]) => name === n));
  for (const name of missing) assert.equal(name, 'migrate', `${name} is registered but has no module`);
});

for (const [name, cmd] of loaded) {
  test(`${name}: usage is the full help text`, () => {
    assert.equal(cmd.name, name);
    assert.match(cmd.usage, new RegExp(`^Usage: proma ${name} `));
    assert.ok(cmd.usage.endsWith('\n') && !cmd.usage.endsWith('\n\n'), 'exactly one trailing newline');
    for (const part of ['Options:', '--root', '-h, --help', 'Exit codes:', '  0  ', '  1  ', '  2  ', 'Example:']) {
      assert.ok(cmd.usage.includes(part), `${name} help lacks "${part}"`);
    }
    assert.match(cmd.usage, /Example:\n {2}proma /);
  });

  test(`${name}: --help and -h print the help on stdout and exit 0`, async () => {
    for (const flag of ['--help', '-h']) {
      const { buf, io } = capture();
      assert.equal(await main([name, flag], io), 0);
      assert.equal(buf.out, cmd.usage);
      assert.equal(buf.err, '');
    }
  });
}

test('proma --help lists every registered command, migrate included', async () => {
  const { buf, io } = capture();
  assert.equal(await main(['--help'], io), 0);
  for (const name of Object.keys(COMMANDS)) assert.match(buf.out, new RegExp(`^ {2}${name} `, 'm'));
  assert.match(buf.out, /^ {2}migrate /m);
  assert.ok(buf.out.endsWith('\n'));
  assert.match(buf.out, /Exit codes:/);
});

test('a usage error prints only the usage line, not the whole help', async () => {
  const { buf, io } = capture();
  assert.equal(await main(['tick', '--bogus'], io), 2);
  assert.equal(buf.err.split('\n').filter(Boolean).length, 2);
  assert.match(buf.err, /^proma tick: unknown option --bogus\nUsage: proma tick /);
});
