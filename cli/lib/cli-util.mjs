// Helpers shared by the command modules and their planners: read a project file, apply and
// report a change plan. (`init`, `upgrade` and `uninstall` all plan a change set and run it the same way.)
import { chmodSync, rmdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { PromaError } from './errors.mjs';
import { writeAll, resolveInside } from './fsx.mjs';
import { linkInfo } from './fsx-safe.mjs';
import { readTextIfExists } from './text.mjs';

/** The text file at root-relative POSIX path `rel` (`{ text, eol, bom }`), or null when absent. */
export const readIf = (root, rel) => readTextIfExists(join(root, ...rel.split('/')));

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

/** Print the touched files, then notes (stdout) and warnings (stderr). */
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
  for (const note of plan.notes) io.stdout(`${note}\n`);
  for (const warning of plan.warnings) io.stderr(`proma ${command}: warning: ${warning}\n`);
}

/**
 * Parse CLI arguments with node:util parseArgs. Returns { parsed } or
 * { exit } (usage errors print to stderr and exit 2, --help prints and exits 0).
 */
export function parseCli(command, usage, options, args, io) {
  let parsed;
  try {
    parsed = parseArgs({ args, options: { ...options, help: { type: 'boolean', short: 'h' } }, allowPositionals: true });
  } catch (err) {
    io.stderr(`proma ${command}: ${err.message}\n${usage}\n`);
    return { exit: 2 };
  }
  if (parsed.values.help) {
    io.stdout(`${usage}\n`);
    return { exit: 0 };
  }
  return { parsed };
}

/** Run `build()` (returns a plan), apply and report it; map errors to exit codes. */
export async function execute(io, command, build, { forceEol = false } = {}) {
  try {
    const plan = build();
    if (plan.error) {
      io.stderr(`proma ${command}: ${plan.error}\n`);
      return plan.exitCode ?? 1;
    }
    report(io, command, plan, applyPlan(io.cwd, plan, { forceEol }));
    return 0;
  } catch (err) {
    if (!(err instanceof PromaError)) throw err;
    io.stderr(`proma ${command}: ${err.message}\n`);
    return err.code === 'E_ARGS' ? 2 : 1;
  }
}
