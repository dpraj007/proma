// proma hook session-start [--format claude|agy|text] [--root <dir>]: print the SessionStart
// context for a harness. The format is explicit, never sniffed from the
// environment. Always exits 0 for session-start; errors go to stderr only.
import { resolve } from 'node:path';
import { today } from '../lib/clock.mjs';
import { EXIT, ROOT_OPTION, buildHelp, parseOrUsage, usageError } from '../lib/cli-util.mjs';
import { FORMATS, buildContext, formatOutput, readStdin, workspaceFrom } from '../lib/hook.mjs';
import { hasProma, resolveRoot } from '../lib/root.mjs';

const USAGE = buildHelp({
  synopsis: 'proma hook session-start [--format claude|agy|text] [--root <dir>]',
  description: 'Harness hook entry point: print the SessionStart context (current task, flags, handoff) for a\nharness. Reads the harness payload on stdin, never blocks a session and prints nothing outside a project.',
  options: [
    ['--format <name>', 'claude (default), agy or text; gemini and codex are aliases of claude'],
    ROOT_OPTION,
  ],
  exitCodes: [[0, 'success, also when there is no project or something went wrong (errors go to stderr)'], [1, 'not used'], [2, 'usage error: an unknown subcommand or option']],
  example: 'proma hook session-start --format claude',
});
const SPEC = { values: ['--format', '--root'], positionals: { min: 1, max: 1 } };
export const STDIN_TIMEOUT_MS = 1000;
export const DEADLINE_MS = 2000;
const ALIASES = { gemini: 'claude', codex: 'claude' };

/**
 * Hard deadline: after `ms` the process exits 0, so a hook can never block a session
 * (the harness treats a non-zero exit or a hang as a failure). The timer is unref'd, so it
 * never keeps a finished process alive. Returns a function that cancels it.
 * A timer cannot interrupt synchronous work: parsing is linear and size-capped instead.
 */
export function armDeadline(ms = DEADLINE_MS, exit = (code) => process.exit(code)) {
  const timer = setTimeout(() => exit(0), ms);
  timer.unref?.();
  return () => clearTimeout(timer);
}

/** The format the user asked for; an unknown value falls back to claude with a note on stderr. */
function formatOf(requested, io) {
  if (requested === undefined) return 'claude';
  const format = ALIASES[requested] ?? requested;
  if (FORMATS.includes(format)) return format;
  io.stderr(`proma hook: unknown format "${requested}", using claude (expected ${FORMATS.join('|')})\n`);
  return 'claude';
}

async function sessionStart(parsed, io) {
  const format = formatOf(parsed.values['--format'], io);
  const raw = typeof io.stdin === 'string' ? io.stdin : await readStdin(process.stdin, STDIN_TIMEOUT_MS);
  const rootOption = parsed.values['--root'];
  const root = resolveRoot({ root: rootOption ? resolve(io.cwd, rootOption) : undefined, cwd: workspaceFrom(raw) ?? io.cwd });
  if (!hasProma(root)) return;
  io.stdout(`${formatOutput(format, buildContext(root, today(io.env)))}\n`);
}

async function run(args, io) {
  const cli = parseOrUsage(io, 'hook', USAGE, args, SPEC);
  if (cli.exit !== undefined) return cli.exit;
  if (cli.parsed.positionals[0] !== 'session-start') {
    return usageError(io, 'hook', `unknown subcommand "${cli.parsed.positionals[0]}"`, USAGE);
  }
  // A real process (stdin not injected) gets the hard deadline; in-process callers do not.
  const disarm = typeof io.stdin === 'string' ? () => {} : armDeadline();
  try {
    await sessionStart(cli.parsed, io);
  } catch (err) {
    io.stderr(`proma hook: ${err?.message ?? err}\n`);
  } finally {
    disarm();
  }
  return EXIT.OK;
}

export default {
  name: 'hook',
  summary: 'Harness hook entry point (session-start prints context, never fails)',
  usage: USAGE,
  run,
};
