// `proma uninstall [--purge --yes] [--force-eol] [--root <dir>]`
import { ROOT_OPTION, buildHelp, execute, parseOrUsage } from '../lib/cli-util.mjs';
import { resolveRoot } from '../lib/root.mjs';
import { planUninstall } from '../lib/uninstall.mjs';

const USAGE = buildHelp({
  synopsis: 'proma uninstall [--purge --yes] [--force-eol] [--root <dir>]',
  description: 'Remove what `proma init` added: the ProMa block in AGENTS.md (and the file if nothing else is left),\nthe @AGENTS.md line in CLAUDE.md and GEMINI.md, the Gemini settings entries ProMa added,\nproma/PROTOCOL.md, the .gitattributes line and a pre-commit hook installed by init.\nThe state files in proma/ are kept.',
  options: [
    ['--purge', 'also delete proma/ (needs --yes; without it the files are listed and nothing changes)'],
    ['--yes', 'confirm --purge'],
    ['--force-eol', 'allow rewriting a file whose line endings are mixed (refused by default)'],
    ROOT_OPTION,
  ],
  attention: 'refused: --purge without --yes, protocol skew, mixed line endings, or a symlink inside proma/',
  example: 'proma uninstall --purge --yes',
});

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
