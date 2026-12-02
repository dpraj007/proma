// proma check: lint a ProMa project against PROTOCOL §22.
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { EXIT, ROOT_OPTION, buildHelp, noProject, parseOrUsage, usageError } from '../lib/cli-util.mjs';
import { loadProject } from '../lib/project.mjs';
import { hasProma, resolveRoot } from '../lib/root.mjs';
import { checkProject } from '../lib/check/index.mjs';
import { onDefaultBranch } from '../lib/check/branch.mjs';
import { INTERNAL_RULE } from '../lib/check/finding.mjs';

const USAGE = buildHelp({
  synopsis: 'proma check [--strict] [--json] [--prev <dir>] [--root <dir>] [--branch <name>]',
  description: 'Lint proma/ against PROTOCOL section 22. Findings go to stdout as file:line: severity rule: message\n(stdout is empty for a clean project); the summary line goes to stderr.',
  options: [
    ['--strict', 'warnings become errors (provisional-id is then an error on the default branch)'],
    ['--json', 'print { ok, errors, warnings, findings } as JSON instead'],
    ['--prev <dir>', 'previous snapshot (a directory holding proma/) for the illegal-transition rule'],
    ROOT_OPTION,
    ['--branch <name>', 'treat <name> as the current branch (default: git; env PROMA_BRANCH)'],
  ],
  exitCodes: [[0, 'no errors'], [1, 'errors found, or no ProMa project here'], [2, 'usage error or internal error']],
  example: 'proma check --strict',
});
const SPEC = { flags: ['--strict', '--json'], values: ['--prev', '--root', '--branch'] };

const isDir = (p) => existsSync(p) && statSync(p).isDirectory();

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
  if (result.findings.some((f) => f.rule === INTERNAL_RULE)) return EXIT.USAGE;
  return result.errors > 0 ? EXIT.ATTENTION : EXIT.OK;
}

function execute(parsed, root, prevRoot, io) {
  const model = loadProject(root);
  const prev = prevRoot ? loadProject(prevRoot) : undefined;
  const strict = parsed.flags.has('--strict');
  const onDefault = onDefaultBranch(root, { branch: parsed.values['--branch'], env: io.env ?? {} });
  const result = checkProject(model, { strict, prev, onDefaultBranch: onDefault });
  if (parsed.flags.has('--json')) {
    const { ok, errors, warnings, findings } = result;
    io.stdout(`${JSON.stringify({ ok, errors, warnings, findings }, null, 2)}\n`);
  } else {
    io.stdout(formatText(result.findings));
    io.stderr(summary(result)); // a trailer, not a result: stdout is exactly the findings
  }
  return exitCodeOf(result);
}

async function run(args, io) {
  const cli = parseOrUsage(io, 'check', USAGE, args, SPEC);
  if (cli.exit !== undefined) return cli.exit;
  const { parsed } = cli;
  try {
    const root = resolveRoot({ root: parsed.values['--root'], cwd: io.cwd });
    if (!hasProma(root)) return noProject(io, 'check', root);
    const prev = parsed.values['--prev'];
    const prevRoot = prev ? resolve(io.cwd, prev) : null;
    if (prevRoot && !isDir(prevRoot)) return usageError(io, 'check', `--prev is not a directory: ${prev}`, USAGE);
    return execute(parsed, root, prevRoot, io);
  } catch (err) {
    io.stderr(`proma check: internal error: ${err instanceof Error ? err.message : String(err)}\n`);
    return EXIT.USAGE;
  }
}

export default {
  name: 'check',
  summary: 'Lint proma/ against PROTOCOL section 22 (exit 1 on errors)',
  usage: USAGE,
  run,
};
