// `proma uninstall [--purge --yes] [--force-eol] [--root <dir>]`
import { execute, parseOrUsage } from '../lib/cli-util.mjs';
import { resolveRoot } from '../lib/root.mjs';
import { planUninstall } from '../lib/uninstall.mjs';

const USAGE = `Usage: proma uninstall [--purge --yes] [--force-eol] [--root <dir>]

Remove what \`proma init\` added: the ProMa block in AGENTS.md (and the file if
nothing else is left), the @AGENTS.md line in CLAUDE.md and GEMINI.md, the
Gemini settings entries ProMa added, proma/PROTOCOL.md, the .gitattributes line
and a pre-commit hook installed by init. The state files in proma/ are kept.

  --purge       also delete proma/ (needs --yes; without it the files are listed and nothing changes)
  --yes         confirm --purge
  --force-eol   allow rewriting a file whose line endings are mixed (refused by default)
  --root <dir>  project root (default: the nearest parent of the cwd that holds proma/STATE.md, else the cwd)
`;

const SPEC = { flags: ['--purge', '--yes', '--force-eol'], values: ['--root'] };

async function run(args, io) {
  const cli = parseOrUsage(io, 'uninstall', USAGE, args, SPEC);
  if (cli.exit !== undefined) return cli.exit;
  const { parsed } = cli;
  const root = resolveRoot({ root: parsed.values['--root'], cwd: io.cwd });
  const plan = () => planUninstall(root, { purge: parsed.flags.has('--purge'), yes: parsed.flags.has('--yes') });
  return execute(io, 'uninstall', root, plan, { forceEol: parsed.flags.has('--force-eol') });
}

export default {
  name: 'uninstall',
  summary: 'remove the ProMa block, CLAUDE.md line and Gemini entries (keeps state)',
  usage: USAGE,
  run,
};
