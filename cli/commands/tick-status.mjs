// proma tick-status [--root <dir>]: exit 0 when the tick is fresh, 1 when overdue, 2 when there is no
// proma/ project (the one place where "no project" is 2: scripts must tell "overdue" from "not a
// project"). One line on stdout.
import { today } from '../lib/clock.mjs';
import { EXIT, noProject, parseOrUsage } from '../lib/cli-util.mjs';
import { loadProject } from '../lib/project.mjs';
import { hasProma, resolveRoot } from '../lib/root.mjs';
import { isDue } from '../lib/tick.mjs';

const USAGE = 'Usage: proma tick-status [--root <dir>]\n';

async function run(args, io) {
  const cli = parseOrUsage(io, 'tick-status', USAGE, args, { values: ['--root'] });
  if (cli.exit !== undefined) return cli.exit;
  const root = resolveRoot({ root: cli.parsed.values['--root'], cwd: io.cwd });
  if (!hasProma(root)) return noProject(io, 'tick-status', root, { code: EXIT.USAGE });
  const model = loadProject(root);
  const now = today(io.env);
  const last = model.state?.frontmatter.values.last_tick ?? 'unknown';
  if (isDue(model, now)) {
    io.stdout(`tick overdue: last_tick ${last}, today ${now}. Run proma tick.\n`);
    return EXIT.ATTENTION;
  }
  io.stdout(`tick fresh: last_tick ${last}.\n`);
  return EXIT.OK;
}

export default {
  name: 'tick-status',
  summary: 'Exit 0 if the daily tick is fresh, 1 if overdue',
  usage: USAGE,
  run,
};
