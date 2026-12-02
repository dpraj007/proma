// proma tick [--force] [--dry-run] [--force-eol] [--agent <id>] [--root <dir>]: the mechanical daily tick
// (PROTOCOL §9). Writes through fsx.writeAll (atomic write set). Never runs git.
import { readFileSync } from 'node:fs';
import { today } from '../lib/clock.mjs';
import { EXIT, ROOT_OPTION, buildHelp, failWith, noProject, parseOrUsage, usageError } from '../lib/cli-util.mjs';
import { writeAll } from '../lib/fsx.mjs';
import { loadProject } from '../lib/project.mjs';
import { hasProma, resolveRoot } from '../lib/root.mjs';
import { AGENT_ID_RE } from '../lib/spec.mjs';
import { planTick } from '../lib/tick.mjs';

const USAGE = buildHelp({
  synopsis: 'proma tick [--force] [--dry-run] [--force-eol] [--agent <harness/model>] [--root <dir>]',
  description: 'Run the mechanical daily tick (PROTOCOL section 9): archive finished records, flag stale inbox\nitems and tasks, self-heal STATE.md, re-render the views and bump last_tick.\nWrites files, never runs git.',
  options: [
    ['--force', 'run even if last_tick is today'],
    ['--dry-run', 'print the summary and the files that would change; write nothing'],
    ['--force-eol', 'allow rewriting files whose line endings are mixed (refused by default)'],
    ['--agent <id>', 'agent id for the LOG lines and last_agent (default: env PROMA_AGENT, else proma-cli/<version>)'],
    ROOT_OPTION,
  ],
  attention: 'no ProMa project here, or the tick was refused (corrupt STATE.md, protocol skew, mixed line endings)',
  example: 'proma tick --dry-run',
});
const SPEC = { flags: ['--force', '--dry-run', '--force-eol'], values: ['--agent', '--root'] };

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

function execute(root, parsed, agent, io) {
  const force = parsed.flags.has('--force');
  const plan = planTick(loadProject(root), today(io.env), { force, agent, logAgent: logAgent() });
  plan.warnings.forEach((w) => io.stderr(`warning: ${w}\n`));
  if (!plan.due && !force) {
    io.stdout(`${plan.summary}\n`);
    return EXIT.OK;
  }
  if (parsed.flags.has('--dry-run')) {
    io.stdout(`${plan.summary}\ndry run, would write:\n${plan.changes.map((c) => `  ${c.path}`).join('\n')}\n`);
    return EXIT.OK;
  }
  const result = writeAll(root, plan.changes, { forceEol: parsed.flags.has('--force-eol') });
  io.stdout(`${plan.summary}\nwrote ${result.written.length} files (nothing committed; review with git diff)\n`);
  return EXIT.OK;
}

async function run(args, io) {
  const cli = parseOrUsage(io, 'tick', USAGE, args, SPEC);
  if (cli.exit !== undefined) return cli.exit;
  const { parsed } = cli;
  const agent = parsed.values['--agent'] ?? envAgent(io.env);
  if (agent !== undefined && !AGENT_ID_RE.test(agent)) return usageError(io, 'tick', `bad agent id: ${agent}`, USAGE);
  const root = resolveRoot({ root: parsed.values['--root'], cwd: io.cwd });
  if (!hasProma(root)) return noProject(io, 'tick', root);
  try {
    return execute(root, parsed, agent, io);
  } catch (err) {
    return failWith(io, 'tick', err);
  }
}

export default {
  name: 'tick',
  summary: 'Run the daily tick: archive, flag, self-heal, re-render views, bump STATE',
  usage: USAGE,
  run,
};
