// `proma upgrade [--force-eol] [--root <dir>]`
import { execute, noProject, parseOrUsage } from '../lib/cli-util.mjs';
import { isProjectRoot, resolveRoot } from '../lib/root.mjs';
import { planUpgrade } from '../lib/upgrade.mjs';

const USAGE = `Usage: proma upgrade [--force-eol] [--root <dir>]

Re-vendor proma/PROTOCOL.md from this tool and refresh the ProMa block in
AGENTS.md. Refuses a v1 project (run \`proma migrate\`) and a project whose
protocol is newer than this tool, or one where \`proma check\` reports errors.
Never commits.

  --force-eol   allow rewriting a file whose line endings are mixed (refused by default)
  --root <dir>  project root (default: the nearest parent of the cwd that holds proma/STATE.md)
`;

const SPEC = { flags: ['--force-eol'], values: ['--root'] };

async function run(args, io) {
  const cli = parseOrUsage(io, 'upgrade', USAGE, args, SPEC);
  if (cli.exit !== undefined) return cli.exit;
  const { parsed } = cli;
  const root = resolveRoot({ root: parsed.values['--root'], cwd: io.cwd });
  if (!isProjectRoot(root)) return noProject(io, 'upgrade', root, { what: 'proma/STATE.md' });
  return execute(io, 'upgrade', root, () => planUpgrade(root, { env: io.env }), { forceEol: parsed.flags.has('--force-eol') });
}

export default {
  name: 'upgrade',
  summary: 're-vendor PROTOCOL.md and refresh the AGENTS.md block',
  usage: USAGE,
  run,
};
