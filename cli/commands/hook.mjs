// proma hook session-start [--format claude|agy|text]: print the SessionStart
// context for a harness. The format is explicit, never sniffed from the
// environment. Always exits 0 for session-start; errors go to stderr only.
import { today } from '../lib/clock.mjs';
import { FORMATS, buildContext, formatOutput, readStdin, workspaceFrom } from '../lib/hook.mjs';
import { findRoot } from '../lib/tick.mjs';

const USAGE = 'proma hook session-start [--format claude|agy|text]';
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

/** Requested format: `--format x` or `--format=x`; unknown values fall back to claude. */
function parseFormat(args, io) {
  const at = args.findIndex((a) => a === '--format' || a.startsWith('--format='));
  if (at < 0) return 'claude';
  const value = args[at].includes('=') ? args[at].split('=')[1] : args[at + 1];
  const format = ALIASES[value] ?? value;
  if (FORMATS.includes(format)) return format;
  io.stderr(`proma hook: unknown format "${value}", using claude (expected ${FORMATS.join('|')})\n`);
  return 'claude';
}

async function sessionStart(args, io) {
  const format = parseFormat(args, io);
  const raw = typeof io.stdin === 'string' ? io.stdin : await readStdin(process.stdin, STDIN_TIMEOUT_MS);
  const root = findRoot(workspaceFrom(raw) ?? io.cwd);
  if (!root) return;
  io.stdout(`${formatOutput(format, buildContext(root, today(io.env)))}\n`);
}

async function run(args, io) {
  if (args[0] !== 'session-start') {
    io.stderr(`usage: ${USAGE}\n`);
    return 2;
  }
  // A real process (stdin not injected) gets the hard deadline; in-process callers do not.
  const disarm = typeof io.stdin === 'string' ? () => {} : armDeadline();
  try {
    await sessionStart(args.slice(1), io);
  } catch (err) {
    io.stderr(`proma hook: ${err?.message ?? err}\n`);
  } finally {
    disarm();
  }
  return 0;
}

export default {
  name: 'hook',
  summary: 'Harness hook entry point (session-start prints context, never fails)',
  usage: USAGE,
  run,
};
