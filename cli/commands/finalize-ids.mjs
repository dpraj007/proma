// proma finalize-ids [--dry-run] [--root <dir>] [--agent <harness/model>]: turn the provisional IDs of
// unattended agents into final IDs after the merge (PROTOCOL §7, §17). Writes one atomic set through
// fsx.writeAll, never runs git.
import { readFileSync } from 'node:fs';
import { today } from '../lib/clock.mjs';
import { EXIT, ROOT_OPTION, buildHelp, failWith, noProject, parseOrUsage, usageError } from '../lib/cli-util.mjs';
import { checkProject } from '../lib/check/index.mjs';
import { planFinalize } from '../lib/finalize.mjs';
import { assertWritable } from '../lib/guard.mjs';
import { writeAll } from '../lib/fsx.mjs';
import { loadProject } from '../lib/project.mjs';
import { hasProma, resolveRoot } from '../lib/root.mjs';
import { AGENT_ID_RE } from '../lib/spec.mjs';

const SPEC = { flags: ['--dry-run', '--force-eol'], values: ['--root', '--agent'] };

const USAGE = buildHelp({
  synopsis: 'proma finalize-ids [--dry-run] [--force-eol] [--root <dir>] [--agent <harness/model>]',
  description: 'Assign final IDs to provisional ones (TASK-<slug>-<n>, IN-<slug>-<n>, ADR-<slug>-<n>) after the merge:\nmint the next final numbers (oldest "opened" first), rewrite every reference in proma/, rename ADR files,\nre-render the views and log one "finalized" line per ID. The mapping goes to stdout. Never runs git.',
  options: [
    ['--dry-run', 'print the mapping, write nothing'],
    ['--force-eol', 'allow rewriting files whose line endings are mixed (refused by default)'],
    ['--agent <id>', 'agent id for the LOG lines (default: env PROMA_AGENT, else proma-cli/<version>)'],
    ROOT_OPTION,
  ],
  attention: 'no ProMa project here, `proma check` reports other errors, or a write was refused (protocol skew, mixed line endings)',
  example: 'proma finalize-ids --dry-run',
});

function defaultAgent(env) {
  if (env.PROMA_AGENT && AGENT_ID_RE.test(env.PROMA_AGENT)) return env.PROMA_AGENT;
  try {
    const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
    return `proma-cli/${pkg.version}`;
  } catch {
    return 'proma-cli/unknown';
  }
}

/** Check errors that block finalizing: every error except the provisional-id rule itself. */
function blockingErrors(model) {
  return checkProject(model).findings.filter((f) => f.severity === 'error' && f.rule !== 'provisional-id');
}

const formatFinding = (f) => `  ${f.file}:${f.line}: ${f.severity} ${f.rule}: ${f.message}\n`;

function report(plan, io) {
  plan.mapping.forEach((m) => io.stdout(`${m.from} -> ${m.to} (${m.file})\n`));
  plan.warnings.forEach((w) => io.stderr(`warning: ${w}\n`));
}

function execute(root, parsed, io) {
  const agent = parsed.values['--agent'] ?? defaultAgent(io.env ?? {});
  const model = loadProject(root);
  const plan = planFinalize(model, { date: today(io.env ?? {}), agent });
  if (plan.mapping.length === 0) {
    io.stdout('nothing to finalize\n');
    return EXIT.OK;
  }
  const blocking = blockingErrors(model);
  if (blocking.length > 0) {
    io.stderr(`proma finalize-ids: refusing to finalize, fix these check errors first (${blocking.length}):\n${blocking.map(formatFinding).join('')}`);
    return EXIT.ATTENTION;
  }
  assertWritable(model);
  report(plan, io);
  if (parsed.flags.has('--dry-run')) {
    io.stdout(`dry run: would write ${plan.changes.length} file changes, nothing written\n`);
    return EXIT.OK;
  }
  const result = writeAll(root, plan.changes, { forceEol: parsed.flags.has('--force-eol') });
  io.stdout(`finalized ${plan.mapping.length} IDs: wrote ${result.written.length}, removed ${result.removed.length} files (nothing committed; review with git diff)\n`);
  return EXIT.OK;
}

async function run(args, io) {
  const cli = parseOrUsage(io, 'finalize-ids', USAGE, args, SPEC);
  if (cli.exit !== undefined) return cli.exit;
  const { parsed } = cli;
  const agent = parsed.values['--agent'];
  if (agent !== undefined && !AGENT_ID_RE.test(agent)) return usageError(io, 'finalize-ids', `bad agent id: ${agent}`, USAGE);
  const root = resolveRoot({ root: parsed.values['--root'], cwd: io.cwd });
  if (!hasProma(root)) return noProject(io, 'finalize-ids', root);
  try {
    return execute(root, parsed, io);
  } catch (err) {
    return failWith(io, 'finalize-ids', err);
  }
}

export default {
  name: 'finalize-ids',
  summary: 'Turn provisional IDs into final IDs and rewrite every reference',
  usage: USAGE,
  run,
};
