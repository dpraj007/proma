// Minimal, dependency-free option parsing shared by command modules.
import { resolve } from 'node:path';

/**
 * Parse `args` against a spec: { flags: ['--check'], values: ['--root'] }.
 * Returns { ok: true, flags: Set, values: Object, positionals: [] } or
 * { ok: false, error } for an unknown option or a value option with no value.
 */
export function parseArgs(args, { flags = [], values = [] } = {}) {
  const seen = new Set();
  const vals = {};
  const positionals = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (flags.includes(arg)) {
      seen.add(arg);
    } else if (values.includes(arg)) {
      const next = args[i + 1];
      if (next === undefined || next.startsWith('--')) return { ok: false, error: `option ${arg} needs a value` };
      vals[arg] = next;
      i += 1;
    } else if (arg.startsWith('--')) {
      return { ok: false, error: `unknown option ${arg}` };
    } else {
      positionals.push(arg);
    }
  }
  return { ok: true, flags: seen, values: vals, positionals };
}

/** The project root: `--root` (resolved against cwd) or the cwd itself. */
export function projectRoot(parsed, io) {
  const cwd = io.cwd ?? process.cwd();
  return parsed.values['--root'] ? resolve(cwd, parsed.values['--root']) : cwd;
}
