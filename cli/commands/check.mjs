// proma check: lint a ProMa project against PROTOCOL §22.
import { existsSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { loadProject } from '../lib/project.mjs';
import { PATHS } from '../lib/spec.mjs';
import { checkProject } from '../lib/check/index.mjs';
import { onDefaultBranch } from '../lib/check/branch.mjs';
import { INTERNAL_RULE } from '../lib/check/finding.mjs';

const USAGE = 'proma check [--strict] [--json] [--prev <dir>] [--root <dir>] [--branch <name>]';
const HELP = `Usage: ${USAGE}

Lint proma/ against PROTOCOL section 22. Exit 0: no errors, 1: errors, 2: usage or internal error.

  --strict         warnings become errors (provisional-id is then an error on the default branch)
  --json           print { ok, errors, warnings, findings } as JSON
  --prev <dir>     previous snapshot (a directory holding proma/) for illegal-transition
  --root <dir>     project root (default: the nearest parent of the cwd that holds proma/)
  --branch <name>  treat <name> as the current branch (default: git; env PROMA_BRANCH)
`;

const VALUE_FLAGS = new Set(['--prev', '--root', '--branch']);
const BOOL_FLAGS = new Set(['--strict', '--json', '--help', '-h']);

/** Parse argv into { options } or { error }. Accepts `--flag value` and `--flag=value`. */
export function parseArgs(args) {
  const options = { strict: false, json: false, help: false, prev: null, root: null, branch: null };
  for (let i = 0; i < args.length; i += 1) {
    const [flag, inline] = args[i].startsWith('--') ? args[i].split(/=(.*)/s, 2) : [args[i], undefined];
    if (BOOL_FLAGS.has(flag) && inline === undefined) {
      options[flag === '-h' ? 'help' : flag.slice(2)] = true;
    } else if (VALUE_FLAGS.has(flag)) {
      const value = inline ?? args[(i += 1)];
      if (!value) return { error: `${flag} needs a value` };
      options[flag.slice(2)] = value;
    } else {
      return { error: `unknown argument: ${args[i]}` };
    }
  }
  return { options };
}

const isDir = (p) => existsSync(p) && statSync(p).isDirectory();

/** Nearest directory at or above `start` that holds proma/; null if none. */
function findRoot(start) {
  for (let dir = start; ; dir = dirname(dir)) {
    if (isDir(join(dir, PATHS.dir))) return dir;
    if (dirname(dir) === dir) return null;
  }
}

function formatText(findings) {
  return findings.map((f) => `${f.file}:${f.line}: ${f.severity} ${f.rule}: ${f.message}\n`).join('');
}

function summary(result) {
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  return result.findings.length === 0
    ? 'proma check: ok\n'
    : `proma check: ${plural(result.errors, 'error')}, ${plural(result.warnings, 'warning')}\n`;
}

function exitCodeOf(result) {
  if (result.findings.some((f) => f.rule === INTERNAL_RULE)) return 2;
  return result.errors > 0 ? 1 : 0;
}

function locate(options, io) {
  const root = options.root ? resolve(io.cwd, options.root) : findRoot(resolve(io.cwd));
  if (!root || !isDir(root)) return { error: `no project root found${options.root ? `: ${options.root}` : ' (no proma/ directory here or above)'}` };
  if (!isDir(join(root, PATHS.dir))) return { error: `not a ProMa project (no proma/ directory): ${root}` };
  const prevRoot = options.prev ? resolve(io.cwd, options.prev) : null;
  if (prevRoot && !isDir(prevRoot)) return { error: `--prev is not a directory: ${options.prev}` };
  return { root, prevRoot };
}

function execute(options, io) {
  const located = locate(options, io);
  if (located.error) return fail(io, located.error);
  const model = loadProject(located.root);
  const prev = located.prevRoot ? loadProject(located.prevRoot) : undefined;
  const onDefault = onDefaultBranch(located.root, { branch: options.branch, env: io.env ?? {} });
  const result = checkProject(model, { strict: options.strict, prev, onDefaultBranch: onDefault });
  if (options.json) {
    const { ok, errors, warnings, findings } = result;
    io.stdout(`${JSON.stringify({ ok, errors, warnings, findings }, null, 2)}\n`);
  } else {
    io.stdout(formatText(result.findings));
    io.stderr(summary(result));
  }
  return exitCodeOf(result);
}

function fail(io, message) {
  io.stderr(`proma check: ${message}\n`);
  return 2;
}

async function run(args, io) {
  const parsed = parseArgs(args);
  if (parsed.error) return fail(io, `${parsed.error}\nUsage: ${USAGE}`);
  if (parsed.options.help) {
    io.stdout(HELP);
    return 0;
  }
  try {
    return execute(parsed.options, io);
  } catch (err) {
    return fail(io, `internal error: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export default {
  name: 'check',
  summary: 'Lint proma/ against PROTOCOL section 22 (exit 1 on errors)',
  usage: USAGE,
  run,
};
