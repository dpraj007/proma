// `proma uninstall [--purge --yes]`
import { parseCli, execute } from '../lib/cli-util.mjs';
import { planUninstall } from '../lib/uninstall.mjs';

const USAGE = `Usage: proma uninstall [--purge --yes] [--force-eol]

Remove what \`proma init\` added: the ProMa block in AGENTS.md (and the file if
nothing else is left), the @AGENTS.md line in CLAUDE.md and GEMINI.md, the
Gemini settings entries ProMa added, proma/PROTOCOL.md, the .gitattributes line
and a pre-commit hook installed by init. The state files in proma/ are kept.

  --purge   also delete proma/ (needs --yes; without it the files are listed and nothing changes)
  --yes     confirm --purge
  --force-eol  allow rewriting a file whose line endings are mixed (refused by default)`;

const OPTIONS = {
  purge: { type: 'boolean' },
  yes: { type: 'boolean' },
  'force-eol': { type: 'boolean' },
};

async function run(args, io) {
  const cli = parseCli('uninstall', USAGE, OPTIONS, args, io);
  if (cli.exit !== undefined) return cli.exit;
  const { values } = cli.parsed;
  const plan = () => planUninstall(io.cwd, { purge: Boolean(values.purge), yes: Boolean(values.yes) });
  return execute(io, 'uninstall', plan, { forceEol: Boolean(values['force-eol']) });
}

export default {
  name: 'uninstall',
  summary: 'remove the ProMa block, CLAUDE.md line and Gemini entries (keeps state)',
  usage: USAGE,
  run,
};
