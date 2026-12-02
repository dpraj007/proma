// SessionStart hook support: build one short context string from proma/ and
// format it for a harness. Reads at most STATE, BACKLOG and INBOX; no network;
// never throws for bad project content (callers wrap everything anyway).
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { daysBetween, isValidDate } from './clock.mjs';
import { refusalFor } from './project.mjs';
import { hasAnswer, parseRecords } from './records.mjs';
import { ENUMS, PATHS, THRESHOLDS, parseId } from './spec.mjs';
import { parseState } from './state.mjs';
import { readTextIfExists } from './text.mjs';

export const FORMATS = Object.freeze(['claude', 'agy', 'text']);
export const MAX_CONTEXT_CHARS = 400;
export const MAX_STATE_BYTES = 256 * 1024;
const MAX_STDIN_BYTES = 1_000_000;
const MAX_JSON_ATTEMPTS = 32;
const WORKSPACE_KEYS = ['cwd', 'workspaceRoot', 'workspace_path'];
const TAIL = 'Read proma/PROTOCOL.md before editing proma/.';
const GENERIC = `ProMa: proma/ exists but STATE.md is missing or unreadable. Run proma check. ${TAIL}`;
const OVERSIZE = `ProMa: proma/STATE.md is larger than 256 KB, so no context was built. Run proma check. ${TAIL}`;
const UNKNOWN = 'unknown';

// Project files are untrusted and this text goes into an agent's prompt: only values that
// match a fixed grammar (a TASK id, an enum member, a valid date) are ever echoed, never
// titles or free text.
const isTaskId = (value) => {
  const p = parseId(String(value));
  return (p.kind === 'final' || p.kind === 'provisional') && p.prefix === 'TASK';
};
const taskLabel = (value) => (value === 'none' || isTaskId(value) ? value : UNKNOWN);

/** Serialize `message` for `format` (`claude` is the default and also fits Codex and Gemini). */
export function formatOutput(format, message) {
  if (format === 'agy') return JSON.stringify({ injectSteps: [{ systemMessage: { systemMessage: message } }] });
  if (format === 'text') return message;
  return JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: message } });
}

/** Workspace directory named by the harness's stdin JSON (`cwd`, `workspaceRoot`, `workspace_path`), or null. */
export function workspaceFrom(raw) {
  try {
    const payload = JSON.parse(raw);
    const hit = WORKSPACE_KEYS.map((k) => payload?.[k]).find((v) => typeof v === 'string' && v.trim() !== '');
    return hit ?? null;
  } catch {
    return null;
  }
}

/** True once the bytes read so far parse as one complete JSON object (the harness payload). */
function isCompleteObject(chunks) {
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text.startsWith('{') || !text.endsWith('}')) return false;
  try {
    const value = JSON.parse(text);
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  } catch {
    return false;
  }
}

/**
 * Collect stdin until a complete JSON object has arrived, the stream ends, the input
 * passes 1 MB, or `timeoutMs` elapses, whichever comes first; then release the stream so
 * a pipe that never closes cannot keep the process alive. Resolves with what arrived.
 */
export function readStdin(stream, timeoutMs) {
  return new Promise((resolve) => {
    if (!stream || stream.isTTY) {
      resolve('');
      return;
    }
    const chunks = [];
    let size = 0;
    let attempts = 0;
    const finish = () => {
      clearTimeout(timer);
      stream.off('data', onData);
      try {
        stream.pause();
        stream.unref?.();
        stream.destroy?.();
      } catch { /* releasing is best effort */ }
      resolve(Buffer.concat(chunks).toString('utf8'));
    };
    const onData = (chunk) => {
      chunks.push(Buffer.from(chunk));
      size += chunk.length;
      attempts += 1; // bounded: a trickle of tiny chunks must not make this quadratic
      if (size > MAX_STDIN_BYTES || (attempts <= MAX_JSON_ATTEMPTS && isCompleteObject(chunks))) finish();
    };
    const timer = setTimeout(finish, timeoutMs);
    stream.on('data', onData);
    stream.once('end', finish);
    stream.once('error', finish);
    stream.once('close', finish);
  });
}

function load(root, rel, parse) {
  try {
    const full = join(root, ...rel.split('/'));
    if (refusalFor(full)) return null; // over 2 MB, or a FIFO or device that could block
    const file = readTextIfExists(full);
    return file ? parse(file.text) : null;
  } catch {
    return null;
  }
}

function taskPart(values, backlog) {
  const id = values.current_task;
  if (id === undefined) return null;
  if (id === 'none') return 'no current task.';
  if (!isTaskId(id)) return `current task ${UNKNOWN}.`;
  const status = backlog?.records.find((r) => r.id === id)?.values.status;
  return `current task ${id}${ENUMS.taskStatus.includes(status) ? ` (${status})` : ''}.`;
}

function inboxPart(inbox, today) {
  const open = (inbox?.records ?? []).filter((r) => r.values.status === 'open');
  const answered = open.filter(hasAnswer).length;
  const ageOf = (r) => daysBetween(r.values.opened, today);
  const red = open.filter((r) => ageOf(r) >= THRESHOLDS.inboxRedDays).length;
  const yellow = open.filter((r) => ageOf(r) >= THRESHOLDS.inboxYellowDays && ageOf(r) < THRESHOLDS.inboxRedDays).length;
  const flags = [red && `${red} red`, yellow && `${yellow} yellow`].filter(Boolean).join(', ');
  return [
    open.length ? `${open.length} open INBOX item${open.length === 1 ? '' : 's'}${flags ? ` (${flags})` : ''}.` : null,
    answered ? `${answered} INBOX answer${answered === 1 ? '' : 's'} to apply (PROTOCOL section 10).` : null,
  ].filter(Boolean).join(' ') || null;
}

function tickPart(last, today) {
  if (isValidDate(last) && last >= today) return null;
  return `Daily tick overdue since ${isValidDate(last) ? last : 'unknown'} — run the tick before new work.`;
}

function handoffPart(state) {
  const h = state.handoff.values;
  return h.state === 'mid-edit' ? `Handoff is mid-edit (task ${taskLabel(h.task)}): ask the human before resuming.` : null;
}

/** True if STATE.md is bigger than the hook will parse. */
function stateTooLarge(root) {
  try {
    return statSync(join(root, ...PATHS.state.split('/'))).size > MAX_STATE_BYTES;
  } catch {
    return false;
  }
}

/**
 * The one-line context for a project root: current task, open INBOX items,
 * tick status and relay warning. At most 400 characters; a generic message
 * when STATE.md cannot be read or is over 256 KB. Only validated values (TASK ids,
 * enum members, dates, counts) are echoed, never titles or free text.
 */
export function buildContext(root, today) {
  if (stateTooLarge(root)) return OVERSIZE;
  const state = load(root, PATHS.state, parseState);
  const fm = state?.frontmatter;
  if (!fm || !fm.present || !fm.closed) return GENERIC;
  const parts = [
    taskPart(fm.values, load(root, PATHS.backlog, parseRecords)),
    inboxPart(load(root, PATHS.inbox, parseRecords), today),
    tickPart(fm.values.last_tick, today),
    handoffPart(state),
    TAIL,
  ].filter(Boolean);
  const text = `ProMa: ${parts.join(' ')}`;
  return text.length <= MAX_CONTEXT_CHARS ? text : `${text.slice(0, MAX_CONTEXT_CHARS - 1)}…`;
}
