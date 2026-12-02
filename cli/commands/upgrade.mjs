// `proma upgrade [--force-eol] [--root <dir>]`
import { ROOT_OPTION, buildHelp, execute, noProject, parseOrUsage } from '../lib/cli-util.mjs';
import { isProjectRoot, resolveRoot } from '../lib/root.mjs';
import { planUpgrade } from '../lib/upgrade.mjs';

const USAGE = buildHelp({
  synopsis: 'proma upgrade [--force-eol] [--root <dir>]',
  description: 'Re-vendor proma/PROTOCOL.md from this tool and refresh the ProMa block in AGENTS.md. Refuses a v1\nproject (run `proma migrate`), a project whose protocol is newer than this tool, and one where\n`proma check` reports errors. Never commits.',
  options: [
    ['--force-eol', 'allow rewriting a file whose line endings are mixed (refused by default)'],
    ROOT_OPTION,
  ],
  attention: 'no ProMa project here, or the upgrade was refused (v1 project, newer protocol, check errors, mixed line endings)',
  example: 'proma upgrade',
});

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
