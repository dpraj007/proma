// proma next-id <TASK|EPIC|IN|ADR> [--provisional]: print the next ID (§7).
import { currentBranch } from '../lib/git.mjs';
import { PromaError } from '../lib/errors.mjs';
import { nextId, nextProvisionalId, provisionalSlug } from '../lib/ids.mjs';
import { loadProject } from '../lib/project.mjs';
import { CORE_PREFIXES } from '../lib/spec.mjs';
import { findRoot } from '../lib/tick.mjs';

const USAGE = 'proma next-id <TASK|EPIC|IN|ADR> [--provisional]';

async function run(args, io) {
  const provisional = args.includes('--provisional');
  const rest = args.filter((a) => a !== '--provisional');
  const prefix = (rest[0] ?? '').toUpperCase();
  if (rest.length !== 1 || !CORE_PREFIXES.includes(prefix)) {
    io.stderr(`proma next-id: expected one of ${CORE_PREFIXES.join(', ')}\nusage: ${USAGE}\n`);
    return 2;
  }
  const root = findRoot(io.cwd);
  if (!root) {
    io.stderr('proma next-id: no proma/ directory found\n');
    return 2;
  }
  try {
    const model = loadProject(root);
    io.stdout(`${provisional ? nextProvisionalId(model, prefix, provisionalSlug(currentBranch(root))) : nextId(model, prefix)}\n`);
    return 0;
  } catch (err) {
    if (!(err instanceof PromaError)) throw err;
    io.stderr(`proma next-id: ${err.message}\n`);
    return 2;
  }
}

export default {
  name: 'next-id',
  summary: 'Print the next free ID (--provisional for unattended agents)',
  usage: USAGE,
  run,
};
