#!/usr/bin/env node
// proma: ProMa 2.0 command line. This is the foundation stub: only --help and
// --version are wired. Commands (init, check, render, tick, ...) are added on
// top of cli/lib/ in later changes.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HELP = `proma - ProMa 2.0 project management CLI

Usage: proma <command> [options]

Options:
  -h, --help       show this help
  -v, --version    print the version

Commands (planned, not wired yet):
  init, check, next-id, render, tick, tick-status, hook, finalize-ids,
  migrate, upgrade, uninstall

Protocol: spec/PROTOCOL.md
`;

function version() {
  const pkg = join(dirname(fileURLToPath(import.meta.url)), '..', 'package.json');
  return JSON.parse(readFileSync(pkg, 'utf8')).version;
}

/** Run the CLI; returns the process exit code. Output goes through `io`. */
export function main(argv, io = { out: (s) => process.stdout.write(s), err: (s) => process.stderr.write(s) }) {
  const [first] = argv;
  if (first === '--version' || first === '-v') {
    io.out(`${version()}\n`);
    return 0;
  }
  if (first === undefined || first === '--help' || first === '-h') {
    io.out(HELP);
    return 0;
  }
  io.err(`proma: command "${first}" is not implemented yet. Try --help.\n`);
  return 2;
}

const invokedDirectly = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (invokedDirectly) process.exitCode = main(process.argv.slice(2));
