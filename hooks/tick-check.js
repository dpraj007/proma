#!/usr/bin/env node
/**
 * tick-check.js — ProMa SessionStart hook
 *
 * Checks whether the daily PM tick is overdue by reading
 * proma/STATE.md in the project directory and comparing the
 * **last_tick:** field to today's date.
 *
 * The project directory is the `cwd` field of the hook's stdin JSON
 * (Claude Code passes it), falling back to process.cwd().
 *
 * When overdue, prints a SessionStart hook-output JSON object whose
 * `additionalContext` is injected into Claude's context. Prints nothing
 * otherwise. Always exits 0 — this hook must never block a session.
 *
 * No external dependencies: only Node.js built-ins (fs, path).
 */

const fs = require("fs");
const path = require("path");

// Max time to wait for stdin before falling back to process.cwd().
const STDIN_TIMEOUT_MS = 300;

function localToday() {
  const now = new Date();
  return (
    now.getFullYear() +
    "-" +
    String(now.getMonth() + 1).padStart(2, "0") +
    "-" +
    String(now.getDate()).padStart(2, "0")
  );
}

function projectDirFrom(raw) {
  try {
    const cwd = JSON.parse(raw).cwd;
    if (typeof cwd === "string" && cwd.length > 0) return cwd;
  } catch (_) {
    // No stdin, or not JSON — fall through.
  }
  return process.cwd();
}

function check(projectDir) {
  let content;
  try {
    content = fs.readFileSync(path.join(projectDir, "proma", "STATE.md"), "utf8");
  } catch (_) {
    // Not initialized or unreadable — stay silent.
    return;
  }

  const match = content.match(/\*\*last_tick:\*\*\s*(\d{4}-\d{2}-\d{2})/);
  if (!match) return; // Field missing/malformed — stay silent.

  const lastTick = match[1];
  if (localToday() > lastTick) {
    console.log(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: "SessionStart",
          additionalContext:
            "ProMa daily tick is overdue (last tick: " +
            lastTick +
            "). Run /proma:tick before starting new work.",
        },
      })
    );
  }
}

function main() {
  let raw = "";
  let done = false;

  const finish = () => {
    if (done) return;
    done = true;
    try {
      check(projectDirFrom(raw));
    } catch (_) {
      // Never fail the session.
    }
    process.exit(0);
  };

  const timer = setTimeout(finish, STDIN_TIMEOUT_MS);
  try {
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => {
      raw += chunk;
    });
    process.stdin.on("end", () => {
      clearTimeout(timer);
      finish();
    });
    process.stdin.on("error", () => {
      clearTimeout(timer);
      finish();
    });
  } catch (_) {
    clearTimeout(timer);
    finish();
  }
}

main();
