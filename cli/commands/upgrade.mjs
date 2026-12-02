// `proma upgrade`
import { parseCli, execute } from '../lib/init.mjs';
import { planUpgrade } from '../lib/upgrade.mjs';

const USAGE = `Usage: proma upgrade

Re-vendor proma/PROTOCOL.md from this tool and refresh the ProMa block in
AGENTS.md. Refuses a v1 project (run \`proma migrate\`) and a project whose
protocol is newer than this tool. Never commits.`;

async function run(args, io) {
  const cli = parseCli('upgrade', USAGE, {}, args, io);
  if (cli.exit !== undefined) return cli.exit;
  return execute(io, 'upgrade', () => planUpgrade(io.cwd, { env: io.env }));
}

export default {
  name: 'upgrade',
  summary: 're-vendor PROTOCOL.md and refresh the AGENTS.md block',
  usage: USAGE,
  run,
};
