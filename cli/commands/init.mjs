// `proma init [name] [desc] [--agent <id>] [--gemini] [--gemini-md] [--claude] [--pre-commit] [--force] [--nested] [--root <dir>]`
import { resolve } from 'node:path';
import { planInit, initOptions } from '../lib/init.mjs';
import { EXIT, execute, parseOrUsage } from '../lib/cli-util.mjs';
import { findEnclosingProject, isProjectRoot } from '../lib/root.mjs';

const USAGE = `Usage: proma init [name] [desc] [--agent <id>] [--gemini] [--gemini-md] [--claude] [--pre-commit] [--force] [--nested] [--root <dir>]

Scaffold proma/ in the current directory (or --root), vendor PROTOCOL.md, add the ProMa
block to AGENTS.md, @AGENTS.md to CLAUDE.md, and .gitattributes.

  --agent <id>   agent id for the first LOG line (default: $PROMA_AGENT, else "unknown")
  --gemini       merge .gemini/settings.json (also done when .gemini/ exists)
  --gemini-md    create GEMINI.md containing @AGENTS.md
  --claude       create CLAUDE.md even without .claude/ or Claude Code
  --pre-commit   install .git/hooks/pre-commit (only if none exists)
  --force        re-scaffold even if proma/STATE.md exists (replaced files are saved in proma/.backup/<stamp>/)
  --force-eol    allow rewriting a file whose line endings are mixed (refused by default)
  --nested       allow a project inside a directory that already belongs to another ProMa project
  --root <dir>   directory to scaffold (default: the current directory; init never walks up)
`;

const SPEC = {
  flags: ['--gemini', '--gemini-md', '--claude', '--pre-commit', '--force', '--force-eol', '--nested'],
  values: ['--agent', '--root'],
  positionals: { max: Infinity },
};

/** The refusal for a root inside another project (nesting is almost always a mistake), or null. */
function nestingError(root, parsed) {
  if (parsed.flags.has('--nested') || isProjectRoot(root)) return null;
  const outer = findEnclosingProject(root);
  if (!outer) return null;
  return `${outer} is already a ProMa project (it has proma/STATE.md), so a project in ${root} would be nested inside it. `
    + 'Run proma from the project root (or pass --root), or pass --nested to create the nested project anyway.';
}

async function run(args, io) {
  const cli = parseOrUsage(io, 'init', USAGE, args, SPEC);
  if (cli.exit !== undefined) return cli.exit;
  const { parsed } = cli;
  const root = resolve(io.cwd, parsed.values['--root'] ?? '.');
  const refusal = nestingError(root, parsed);
  if (refusal) {
    io.stderr(`proma init: ${refusal}\n`);
    return EXIT.ATTENTION;
  }
  const forceEol = parsed.flags.has('--force-eol');
  return execute(io, 'init', root, () => planInit(root, initOptions(root, parsed, io.env)), { forceEol });
}

export default {
  name: 'init',
  summary: 'scaffold proma/ and wire AGENTS.md, CLAUDE.md and Gemini settings',
  usage: USAGE,
  run,
};
