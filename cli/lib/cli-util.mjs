// Helpers shared by the command modules: the exit-code convention, usage and "no project" errors,
// and the plan/apply/report cycle that `init`, `upgrade` and `uninstall` share.
// See "Command conventions" in README.md.
import { chmodSync, rmdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from './args.mjs';
import { PromaError } from './errors.mjs';
import { writeAll, resolveInside } from './fsx.mjs';
import { linkInfo } from './fsx-safe.mjs';
import { readTextIfExists } from './text.mjs';

/** Exit codes (see "Command conventions" in README.md). */
export const EXIT = Object.freeze({ OK: 0, ATTENTION: 1, USAGE: 2 });

/** The text file at root-relative POSIX path `rel` (`{ text, eol, bom }`), or null when absent. */
export const readIf = (root, rel) => readTextIfExists(join(root, ...rel.split('/')));

/** The first line of a command's help text: `Usage: proma <name> ...`. */
export const usageLine = (usage) => usage.split('\n', 1)[0];

/** Report a usage error on stderr, with the usage line; returns the usage exit code (2). */
export function usageError(io, name, message, usage) {
  io.stderr(`proma ${name}: ${message}\n${usageLine(usage)}\n`);
  return EXIT.USAGE;
}

/** Parse `args` against `spec` (see args.mjs). Returns { parsed } or { exit } (a usage error, already reported). */
export function parseOrUsage(io, name, usage, args, spec) {
  const parsed = parseArgs(args, spec);
  return parsed.ok ? { parsed } : { exit: usageError(io, name, parsed.error, usage) };
}

/** Report "no ProMa project" on stderr; returns `code` (1, the project needs attention, unless a command says otherwise). */
export function noProject(io, name, root, { what = 'proma/ directory', code = EXIT.ATTENTION } = {}) {
  io.stderr(`proma ${name}: no ProMa project found: no ${what} in ${root}. Run \`proma init\` first.\n`);
  return code;
}

/** Exit code for a PromaError: a bad argument is a usage error (2); every other one is a refusal the user can act on (1). */
export const exitFor = (err) => (err.code === 'E_ARGS' ? EXIT.USAGE : EXIT.ATTENTION);

/** Report a PromaError on stderr and return its exit code; anything else is an internal error and is rethrown. */
export function failWith(io, name, err) {
  if (!(err instanceof PromaError)) throw err;
  io.stderr(`proma ${name}: ${err.message}\n`);
  return exitFor(err);
}

/** Write a plan with one `writeAll` call (`forceEol` allows rewriting mixed-EOL files), then apply modes and prune empty directories. */
export function applyPlan(root, plan, { forceEol = false } = {}) {
  const result = writeAll(root, plan.files, { forceEol });
  for (const rel of plan.executable ?? []) {
    try { chmodSync(resolveInside(root, rel), 0o755); } catch { /* no POSIX modes (Windows) */ }
  }
  for (const rel of plan.removeDirs ?? []) {
    try {
      if (!linkInfo(root, rel).link) rmdirSync(resolveInside(root, rel));
    } catch { /* not empty or already gone */ }
  }
  return result;
}

/** Print the touched files and any backup on stdout, then the notes and warnings on stderr. */
export function report(io, command, plan, result) {
  const created = new Set(result.created);
  const lines = [
    ...result.written.map((p) => `  ${created.has(p) ? 'created ' : 'modified'} ${p}`),
    ...result.removed.map((p) => `  removed  ${p}`),
  ];
  io.stdout(lines.length > 0 ? `proma ${command}:\n${lines.join('\n')}\n` : `proma ${command}: nothing to change\n`);
  if (result.backupDir) {
    io.stdout(`backup: ${result.backedUp.length} original file(s) saved in ${result.backupDir}/ (git-ignored; delete when no longer needed)\n`);
  }
  for (const note of plan.notes) io.stderr(`${note}\n`);
  for (const warning of plan.warnings) io.stderr(`proma ${command}: warning: ${warning}\n`);
}

/** Run `build()` (returns a plan) for the project at `root`, apply and report it. */
export async function execute(io, command, root, build, { forceEol = false } = {}) {
  try {
    const plan = build();
    if (plan.error) {
      io.stderr(`proma ${command}: ${plan.error}\n`);
      return plan.exitCode ?? EXIT.ATTENTION;
    }
    report(io, command, plan, applyPlan(root, plan, { forceEol }));
    return EXIT.OK;
  } catch (err) {
    return failWith(io, command, err);
  }
}

/** The `--root` line every command shares. */
export const ROOT_OPTION = ['--root <dir>', 'project root (default: the nearest parent of the cwd that holds proma/STATE.md)'];

/**
 * A command's full help text (what `proma <command> --help` prints and what `usage` holds):
 * the usage line, a description, options, exit codes and one example, ending with a newline.
 * `attention` says what exit 1 means for this command; `exitCodes` replaces the whole table.
 */
export function buildHelp({ synopsis, description, options = [], attention, exitCodes, example }) {
  const all = [...options, ['-h, --help', 'show this help']];
  const width = Math.max(...all.map(([name]) => name.length));
  const codes = exitCodes ?? [[0, 'success'], [1, attention], [2, 'usage error or internal error']];
  return `${[
    `Usage: ${synopsis}`,
    '',
    description,
    '',
    'Options:',
    ...all.map(([name, text]) => `  ${name.padEnd(width)}  ${text}`),
    '',
    'Exit codes:',
    ...codes.map(([code, text]) => `  ${code}  ${text}`),
    '',
    'Example:',
    `  ${example}`,
  ].join('\n')}\n`;
}
