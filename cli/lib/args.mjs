// The one argument parser every command module uses (see "Command conventions" in README.md).
// Dependency-free and strict: an unknown option, a value option without a value, or a positional the
// command does not take is an error, which the command reports as a usage error (exit 2).

const isOption = (arg) => arg.length > 1 && arg.startsWith('-');

/**
 * Parse `args` against a spec:
 *   flags       boolean options, e.g. ['--check']
 *   values      options that take a value, e.g. ['--root']; accepted as `--root x` and `--root=x`
 *   aliases     short names, e.g. { '-r': '--root' }
 *   positionals { min = 0, max = 0 }: how many bare arguments the command takes
 * A value option never swallows a following option (`--agent --force` is an error); `--` ends option
 * parsing. Returns { ok: true, flags: Set, values: { '--root': 'x' }, positionals: [] } or { ok: false, error }.
 */
export function parseArgs(args, { flags = [], values = [], aliases = {}, positionals: limits = {} } = {}) {
  const { min = 0, max = 0 } = limits;
  const seen = new Set();
  const vals = {};
  const rest = [];
  const known = (name) => flags.includes(name) || values.includes(name);
  const fail = (error) => ({ ok: false, error });
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--') {
      rest.push(...args.slice(i + 1));
      break;
    }
    if (!isOption(arg)) {
      rest.push(arg);
      continue;
    }
    const eq = arg.startsWith('--') ? arg.indexOf('=') : -1;
    const given = eq < 0 ? arg : arg.slice(0, eq);
    const name = Object.hasOwn(aliases, given) ? aliases[given] : given;
    if (!known(name)) return fail(`unknown option ${given}`);
    if (flags.includes(name)) {
      if (eq >= 0) return fail(`option ${name} does not take a value`);
      seen.add(name);
      continue;
    }
    const value = eq >= 0 ? arg.slice(eq + 1) : args[i + 1];
    if (value === undefined || value === '' || (eq < 0 && (value.startsWith('--') || Object.hasOwn(aliases, value)))) {
      return fail(`option ${name} needs a value`);
    }
    vals[name] = value;
    if (eq < 0) i += 1;
  }
  if (rest.length > max) return fail(`unexpected argument ${rest[max]}`);
  if (rest.length < min) return fail(`missing argument${min > 1 ? 's' : ''} (expected ${min === max ? '' : 'at least '}${min})`);
  return { ok: true, flags: seen, values: vals, positionals: rest };
}
