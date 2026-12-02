// proma tick [--force] [--dry-run] [--force-eol] [--agent <id>]: the mechanical daily tick
// (PROTOCOL §9). Writes through fsx.writeAll (atomic write set). Never runs git.
import { readFileSync } from 'node:fs';
import { today } from '../lib/clock.mjs';
import { PromaError } from '../lib/errors.mjs';
import { writeAll } from '../lib/fsx.mjs';
import { loadProject } from '../lib/project.mjs';
import { AGENT_ID_RE } from '../lib/spec.mjs';
import { findRoot, planTick } from '../lib/tick.mjs';

const USAGE = 'proma tick [--force] [--dry-run] [--force-eol] [--agent <harness/model>]';

/** The agent the user named (PROMA_AGENT), else undefined: tick then keeps `last_agent`. */
const envAgent = (env) => (env.PROMA_AGENT && AGENT_ID_RE.test(env.PROMA_AGENT) ? env.PROMA_AGENT : undefined);

/** The id LOG lines carry when no agent was named. */
function logAgent() {
  try {
    const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
    return `proma-cli/${pkg.version}`;
  } catch {
    return 'proma-cli/unknown';
  }
}

function parseArgs(args, env) {
  const opts = { force: false, dryRun: false, forceEol: false, agent: envAgent(env), bad: null };
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a === '--force') opts.force = true;
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--force-eol') opts.forceEol = true;
    else if (a === '--agent') {
      opts.agent = args[i + 1] ?? '';
      i += 1;
    } else opts.bad = `unknown argument: ${a}`;
  }
  if (!opts.bad && opts.agent !== undefined && !AGENT_ID_RE.test(opts.agent)) opts.bad = `bad agent id: ${opts.agent}`;
  return opts;
}

async function run(args, io) {
  const opts = parseArgs(args, io.env);
  if (opts.bad) {
    io.stderr(`proma tick: ${opts.bad}\nusage: ${USAGE}\n`);
    return 2;
  }
  const root = findRoot(io.cwd);
  if (!root) {
    io.stderr('proma tick: no proma/ directory found (run proma init)\n');
    return 2;
  }
  try {
    const plan = planTick(loadProject(root), today(io.env), { force: opts.force, agent: opts.agent, logAgent: logAgent() });
    if (!plan.due && !opts.force) {
      io.stdout(`${plan.summary}\n`);
      return 0;
    }
    if (opts.dryRun) {
      io.stdout(`${plan.summary}\ndry run, would write:\n${plan.changes.map((c) => `  ${c.path}`).join('\n')}\n`);
      return 0;
    }
    const result = writeAll(root, plan.changes, { forceEol: opts.forceEol });
    io.stdout(`${plan.summary}\nwrote ${result.written.length} files (nothing committed; review with git diff)\n`);
    return 0;
  } catch (err) {
    if (!(err instanceof PromaError)) throw err;
    io.stderr(`proma tick: ${err.message}\n`);
    return 1;
  }
}

export default {
  name: 'tick',
  summary: 'Run the daily tick: archive, flag, self-heal, re-render views, bump STATE',
  usage: USAGE,
  run,
};
