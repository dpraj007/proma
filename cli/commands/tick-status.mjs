// proma tick-status: exit 0 when the tick is fresh, 1 when overdue, 2 when
// there is no proma/ project. One line on stdout.
import { today } from '../lib/clock.mjs';
import { loadProject } from '../lib/project.mjs';
import { findRoot, isDue } from '../lib/tick.mjs';

async function run(_args, io) {
  const root = findRoot(io.cwd);
  if (!root) {
    io.stderr('proma tick-status: no proma/ directory found\n');
    return 2;
  }
  const model = loadProject(root);
  const now = today(io.env);
  const last = model.state?.frontmatter.values.last_tick ?? 'unknown';
  if (isDue(model, now)) {
    io.stdout(`tick overdue: last_tick ${last}, today ${now}. Run proma tick.\n`);
    return 1;
  }
  io.stdout(`tick fresh: last_tick ${last}.\n`);
  return 0;
}

export default {
  name: 'tick-status',
  summary: 'Exit 0 if the daily tick is fresh, 1 if overdue',
  usage: 'proma tick-status',
  run,
};
