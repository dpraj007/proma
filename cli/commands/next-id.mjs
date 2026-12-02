// proma next-id <TASK|EPIC|IN|ADR> [--provisional] [--root <dir>]: print the next ID (§7).
import { EXIT, ROOT_OPTION, buildHelp, failWith, noProject, parseOrUsage, usageError } from '../lib/cli-util.mjs';
import { currentBranch } from '../lib/git.mjs';
import { nextId, nextProvisionalId, provisionalSlug } from '../lib/ids.mjs';
import { loadProject } from '../lib/project.mjs';
import { hasProma, resolveRoot } from '../lib/root.mjs';
import { CORE_PREFIXES } from '../lib/spec.mjs';

const USAGE = buildHelp({
  synopsis: 'proma next-id <TASK|EPIC|IN|ADR> [--provisional] [--root <dir>]',
  description: 'Print the next free ID for a prefix (PROTOCOL section 7): the ID and a newline on stdout, nothing else.',
  options: [
    ['--provisional', 'print a provisional ID (TASK-<slug>-<n>) for unattended agents; not for EPIC'],
    ROOT_OPTION,
  ],
  attention: 'no ProMa project here, or the project could not be read',
  example: 'proma next-id TASK',
});
const SPEC = { flags: ['--provisional'], values: ['--root'], positionals: { min: 1, max: 1 } };

async function run(args, io) {
  const cli = parseOrUsage(io, 'next-id', USAGE, args, SPEC);
  if (cli.exit !== undefined) return cli.exit;
  const { parsed } = cli;
  const prefix = parsed.positionals[0].toUpperCase();
  if (!CORE_PREFIXES.includes(prefix)) return usageError(io, 'next-id', `expected one of ${CORE_PREFIXES.join(', ')}`, USAGE);
  const root = resolveRoot({ root: parsed.values['--root'], cwd: io.cwd });
  if (!hasProma(root)) return noProject(io, 'next-id', root);
  try {
    const model = loadProject(root);
    const id = parsed.flags.has('--provisional') ? nextProvisionalId(model, prefix, provisionalSlug(currentBranch(root))) : nextId(model, prefix);
    io.stdout(`${id}\n`);
    return EXIT.OK;
  } catch (err) {
    return failWith(io, 'next-id', err);
  }
}

export default {
  name: 'next-id',
  summary: 'Print the next free ID (--provisional for unattended agents)',
  usage: USAGE,
  run,
};
