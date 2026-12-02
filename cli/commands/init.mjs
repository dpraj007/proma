// `proma init [name] [desc] [--agent <id>] [--gemini] [--gemini-md] [--claude] [--pre-commit] [--force]`
import { planInit, initOptions } from '../lib/init.mjs';
import { parseCli, execute } from '../lib/cli-util.mjs';

const USAGE = `Usage: proma init [name] [desc] [--agent <id>] [--gemini] [--gemini-md] [--claude] [--pre-commit] [--force]

Scaffold proma/ in the current directory, vendor PROTOCOL.md, add the ProMa
block to AGENTS.md, @AGENTS.md to CLAUDE.md, and .gitattributes.

  --agent <id>   agent id for the first LOG line (default: $PROMA_AGENT, else "unknown")
  --gemini       merge .gemini/settings.json (also done when .gemini/ exists)
  --gemini-md    create GEMINI.md containing @AGENTS.md
  --claude       create CLAUDE.md even without .claude/ or Claude Code
  --pre-commit   install .git/hooks/pre-commit (only if none exists)
  --force        re-scaffold even if proma/STATE.md exists (replaced files are saved in proma/.backup/<stamp>/)
  --force-eol    allow rewriting a file whose line endings are mixed (refused by default)`;

const OPTIONS = {
  agent: { type: 'string' },
  gemini: { type: 'boolean' },
  'gemini-md': { type: 'boolean' },
  claude: { type: 'boolean' },
  'pre-commit': { type: 'boolean' },
  force: { type: 'boolean' },
  'force-eol': { type: 'boolean' },
};

async function run(args, io) {
  const cli = parseCli('init', USAGE, OPTIONS, args, io);
  if (cli.exit !== undefined) return cli.exit;
  const forceEol = Boolean(cli.parsed.values['force-eol']);
  return execute(io, 'init', () => planInit(io.cwd, initOptions(io.cwd, cli.parsed, io.env)), { forceEol });
}

export default {
  name: 'init',
  summary: 'scaffold proma/ and wire AGENTS.md, CLAUDE.md and Gemini settings',
  usage: USAGE,
  run,
};
