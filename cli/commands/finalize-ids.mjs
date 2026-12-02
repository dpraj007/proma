// proma finalize-ids [--dry-run] [--root <dir>] [--agent <harness/model>]: turn the provisional IDs of
// unattended agents into final IDs after the merge (PROTOCOL §7, §17). Writes one atomic set through
// fsx.writeAll, never runs git.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs, projectRoot } from '../lib/args.mjs';
import { today } from '../lib/clock.mjs';
import { PromaError } from '../lib/errors.mjs';
import { checkProject } from '../lib/check/index.mjs';
import { planFinalize } from '../lib/finalize.mjs';
import { assertWritable } from '../lib/guard.mjs';
import { writeAll } from '../lib/fsx.mjs';
import { loadProject } from '../lib/project.mjs';
import { AGENT_ID_RE, PATHS } from '../lib/spec.mjs';
import { findRoot } from '../lib/tick.mjs';

const USAGE = `Usage: proma finalize-ids [--dry-run] [--force-eol] [--root <dir>] [--agent <harness/model>]

Assign final IDs to provisional ones (TASK-<slug>-<n>, IN-<slug>-<n>, ADR-<slug>-<n>) after the merge:
mint the next final numbers (oldest 'opened' first), rewrite every reference in proma/, rename ADR files,
re-render the views and log one 'finalized' line per ID. Refuses to run while check reports other errors.
  --dry-run        print the mapping, write nothing
  --force-eol      allow rewriting files whose line endings are mixed (refused by default)
  --root <dir>     project root (default: the nearest parent of the cwd that holds proma/)
  --agent <id>     agent id for the LOG lines (default: env PROMA_AGENT, else proma-cli/<version>)
`;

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
export function blockingErrors(model) {
  return checkProject(model).findings.filter((f) => f.severity === 'error' && f.rule !== 'provisional-id');
}

const formatFinding = (f) => `  ${f.file}:${f.line}: ${f.severity} ${f.rule}: ${f.message}\n`;

function locate(parsed, io) {
  const root = parsed.values['--root'] ? projectRoot(parsed, io) : findRoot(io.cwd);
  return root && existsSync(join(root, PATHS.dir)) ? root : null;
}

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
    return 0;
  }
  const blocking = blockingErrors(model);
  if (blocking.length > 0) {
    io.stderr(`proma finalize-ids: refusing to finalize, fix these check errors first (${blocking.length}):\n${blocking.map(formatFinding).join('')}`);
    return 1;
  }
  assertWritable(model);
  report(plan, io);
  if (parsed.flags.has('--dry-run')) {
    io.stdout(`dry run: would write ${plan.changes.length} file changes, nothing written\n`);
    return 0;
  }
  const result = writeAll(root, plan.changes, { forceEol: parsed.flags.has('--force-eol') });
  io.stdout(`finalized ${plan.mapping.length} IDs: wrote ${result.written.length}, removed ${result.removed.length} files (nothing committed; review with git diff)\n`);
  return 0;
}

async function run(args, io) {
  const parsed = parseArgs(args, { flags: ['--dry-run', '--force-eol'], values: ['--root', '--agent'] });
  const bad = !parsed.ok ? parsed.error
    : parsed.values['--agent'] !== undefined && !AGENT_ID_RE.test(parsed.values['--agent']) ? `bad agent id: ${parsed.values['--agent']}`
      : parsed.positionals.length > 0 ? `unexpected argument ${parsed.positionals[0]}` : null;
  if (bad) {
    io.stderr(`proma finalize-ids: ${bad}\n${USAGE}`);
    return 2;
  }
  const root = locate(parsed, io);
  if (!root) {
    io.stderr('proma finalize-ids: no proma/ directory found (run proma init)\n');
    return 2;
  }
  try {
    return execute(root, parsed, io);
  } catch (err) {
    if (!(err instanceof PromaError)) throw err;
    io.stderr(`proma finalize-ids: ${err.message}\n`);
    return err.code === 'E_ROOT' ? 2 : 1;
  }
}

export default {
  name: 'finalize-ids',
  summary: 'Turn provisional IDs into final IDs and rewrite every reference',
  usage: USAGE,
  run,
};
