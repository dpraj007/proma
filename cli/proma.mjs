#!/usr/bin/env node
// proma: ProMa 2.0 command line. Dispatches to cli/commands/<name>.mjs modules,
// each exporting { name, summary, usage, run(args, io) -> exit code }.
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));

/** Registered commands, in help order: name -> one-line summary. */
export const COMMANDS = Object.freeze({
  init: 'scaffold proma/ and the AGENTS.md block',
  check: 'lint proma/ against the protocol',
  render: 'regenerate TODO.md and PROGRESS.md',
  tick: 'run the daily tick (archive, flags, views)',
  'tick-status': 'exit 1 if the daily tick is overdue',
  'next-id': 'print the next free ID for a prefix',
  hook: 'harness hook entry point (session-start)',
  'finalize-ids': 'turn provisional IDs into final ones',
  migrate: 'upgrade a v1 proma/ directory to protocol 2.0',
  upgrade: 'refresh the vendored protocol and the block',
  uninstall: 'remove ProMa integration (keeps state)',
});

function version() {
  return JSON.parse(readFileSync(join(HERE, '..', 'package.json'), 'utf8')).version;
}

const HELP_FOOTER = [
  'Every command finds its project from the current directory upwards (the nearest proma/STATE.md) and',
  'accepts --root <dir> to name it. `proma init` never walks up.',
  '',
  'Exit codes:',
  '  0  success',
  '  1  the project needs attention: check errors, a stale view, an overdue tick, a refused write, no project here',
  '  2  usage error or internal error (tick-status also returns 2 for "no proma/ here")',
  '',
  'Output: results go to stdout; warnings, notes and errors go to stderr.',
].join('\n');

function help() {
  const width = Math.max(...Object.keys(COMMANDS).map((n) => n.length));
  const lines = Object.entries(COMMANDS).map(([n, s]) => `  ${n.padEnd(width)}  ${s}`);
  return `proma - ProMa 2.0 project management CLI

Usage: proma <command> [options]
       proma <command> --help

Commands:
${lines.join('\n')}

Options:
  -h, --help     show this help
  -v, --version  print the version

${HELP_FOOTER}

Protocol: proma/PROTOCOL.md (spec/PROTOCOL.md in the package)
`;
}

const COMMANDS_DIR = join(HERE, 'commands');

/**
 * The default export of `<dir>/<name>.mjs`, or null when that file does not exist.
 * Anything else that goes wrong, such as a broken import inside an existing command, is thrown: it is
 * an internal error and must not pose as "not available".
 */
export async function loadCommand(name, dir = COMMANDS_DIR) {
  const file = join(dir, `${name}.mjs`);
  if (!existsSync(file)) return null;
  return (await import(pathToFileURL(file).href)).default;
}

const defaultIo = () => ({
  cwd: process.cwd(),
  env: process.env,
  stdout: (s) => process.stdout.write(s),
  stderr: (s) => process.stderr.write(s),
});

/** Run the CLI; resolves to the process exit code. All output goes through `io`. */
export async function main(argv, io = defaultIo()) {
  const [first, ...rest] = argv;
  if (first === '--version' || first === '-v') {
    io.stdout(`${version()}\n`);
    return 0;
  }
  if (first === undefined || first === '--help' || first === '-h' || first === 'help') {
    io.stdout(help());
    return 0;
  }
  if (!Object.hasOwn(COMMANDS, first)) {
    io.stderr(`proma: unknown command "${first}". Try \`proma --help\`.\n`);
    return 2;
  }
  return runCommand(first, rest, io);
}

async function runCommand(name, args, io) {
  try {
    const cmd = await loadCommand(name);
    if (!cmd) {
      io.stderr(`proma ${name}: not available in this build yet.\n`);
      return 2;
    }
    if (args.includes('--help') || args.includes('-h')) {
      io.stdout(cmd.usage.endsWith('\n') ? cmd.usage : `${cmd.usage}\n`);
      return 0;
    }
    return await cmd.run(args, io);
  } catch (e) {
    io.stderr(`proma ${name}: ${e && e.message ? e.message : String(e)}\n`);
    if (io.env && io.env.PROMA_DEBUG) io.stderr(`${e && e.stack}\n`);
    return 2;
  }
}

function invokedDirectly() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (invokedDirectly()) {
  main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
