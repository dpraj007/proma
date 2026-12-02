// `proma upgrade`
import { parseCli, execute } from '../lib/cli-util.mjs';
import { planUpgrade } from '../lib/upgrade.mjs';

const USAGE = `Usage: proma upgrade [--force-eol]

Re-vendor proma/PROTOCOL.md from this tool and refresh the ProMa block in
AGENTS.md. Refuses a v1 project (run \`proma migrate\`) and a project whose
protocol is newer than this tool, or one where \`proma check\` reports errors.
Never commits.

  --force-eol  allow rewriting a file whose line endings are mixed (refused by default)`;

const OPTIONS = { 'force-eol': { type: 'boolean' } };

async function run(args, io) {
  const cli = parseCli('upgrade', USAGE, OPTIONS, args, io);
  if (cli.exit !== undefined) return cli.exit;
  return execute(io, 'upgrade', () => planUpgrade(io.cwd, { env: io.env }), { forceEol: Boolean(cli.parsed.values['force-eol']) });
}

export default {
  name: 'upgrade',
  summary: 're-vendor PROTOCOL.md and refresh the AGENTS.md block',
  usage: USAGE,
  run,
};
