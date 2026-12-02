// SessionStart hook support: build one short context string from proma/ and
// format it for a harness. Reads at most STATE, BACKLOG and INBOX; no network;
// never throws for bad project content (callers wrap everything anyway).
import { join } from 'node:path';
import { daysBetween, isValidDate } from './clock.mjs';
import { hasAnswer, parseRecords } from './records.mjs';
import { PATHS, THRESHOLDS } from './spec.mjs';
import { parseState } from './state.mjs';
import { readTextIfExists } from './text.mjs';

export const FORMATS = Object.freeze(['claude', 'agy', 'text']);
export const MAX_CONTEXT_CHARS = 400;
const MAX_STDIN_BYTES = 1_000_000;
const WORKSPACE_KEYS = ['cwd', 'workspaceRoot', 'workspace_path'];
const TAIL = 'Read proma/PROTOCOL.md before editing proma/.';
const GENERIC = `ProMa: proma/ exists but STATE.md is missing or unreadable. Run proma check. ${TAIL}`;

/** Printable ASCII only, short: project values are untrusted text going into a prompt. */
const clean = (value) => String(value ?? '').replace(/[^\x20-\x7e]/g, '').slice(0, 40);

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

/**
 * Collect stdin for at most `timeoutMs`, then release the stream so a pipe that
 * never closes cannot keep the process alive. Resolves with what arrived.
 */
export function readStdin(stream, timeoutMs) {
  return new Promise((resolve) => {
    if (!stream || stream.isTTY) {
      resolve('');
      return;
    }
    const chunks = [];
    let size = 0;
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
      if (size > MAX_STDIN_BYTES) finish();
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
    const file = readTextIfExists(join(root, ...rel.split('/')));
    return file ? parse(file.text) : null;
  } catch {
    return null;
  }
}

function taskPart(values, backlog) {
  const id = values.current_task;
  if (id === undefined) return null;
  if (id === 'none') return 'no current task.';
  const status = backlog?.records.find((r) => r.id === id)?.values.status;
  return `current task ${clean(id)}${status ? ` (${clean(status)})` : ''}.`;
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
  return h.state === 'mid-edit' ? `Handoff is mid-edit (task ${clean(h.task)}): ask the human before resuming.` : null;
}

/**
 * The one-line context for a project root: current task, open INBOX items,
 * tick status and relay warning. At most 400 characters; a generic message
 * when STATE.md cannot be read.
 */
export function buildContext(root, today) {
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
