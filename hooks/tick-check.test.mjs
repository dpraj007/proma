import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "tick-check.js");

function localToday() {
  const d = new Date();
  return (
    d.getFullYear() +
    "-" +
    String(d.getMonth() + 1).padStart(2, "0") +
    "-" +
    String(d.getDate()).padStart(2, "0")
  );
}

function makeProject(stateContent) {
  const dir = mkdtempSync(join(tmpdir(), "proma-tick-"));
  if (stateContent !== null) {
    mkdirSync(join(dir, "proma"));
    writeFileSync(join(dir, "proma", "STATE.md"), stateContent);
  }
  return dir;
}

function run({ cwd, input }) {
  return spawnSync(process.execPath, [SCRIPT], {
    cwd,
    input,
    encoding: "utf8",
    timeout: 8000,
  });
}

function withProject(stateContent, fn) {
  const dir = makeProject(stateContent);
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("overdue tick emits SessionStart additionalContext JSON", () => {
  withProject("# STATE\n\n**last_tick:** 2026-01-01\n", (dir) => {
    const r = run({ cwd: dir, input: "" });
    assert.equal(r.status, 0);
    const out = JSON.parse(r.stdout);
    assert.equal(out.hookSpecificOutput.hookEventName, "SessionStart");
    assert.equal(
      out.hookSpecificOutput.additionalContext,
      "ProMa daily tick is overdue (last tick: 2026-01-01). Run /proma:tick before starting new work."
    );
    assert.equal(out.notification, undefined);
  });
});

test("fresh tick prints nothing", () => {
  withProject(`# STATE\n\n**last_tick:** ${localToday()}\n`, (dir) => {
    const r = run({ cwd: dir, input: "" });
    assert.equal(r.status, 0);
    assert.equal(r.stdout, "");
  });
});

test("missing STATE.md prints nothing and exits 0", () => {
  withProject(null, (dir) => {
    const r = run({ cwd: dir, input: "" });
    assert.equal(r.status, 0);
    assert.equal(r.stdout, "");
  });
});

test("malformed STATE.md exits 0 with no output", () => {
  withProject("garbage \u0000 no tick field here\n**last_tick:** not-a-date\n", (dir) => {
    const r = run({ cwd: dir, input: "" });
    assert.equal(r.status, 0);
    assert.equal(r.stdout, "");
  });
});

test("malformed stdin JSON falls back to process.cwd()", () => {
  withProject("**last_tick:** 2026-01-01\n", (dir) => {
    const r = run({ cwd: dir, input: "{not json" });
    assert.equal(r.status, 0);
    assert.match(JSON.parse(r.stdout).hookSpecificOutput.additionalContext, /overdue/);
  });
});

test("stdin cwd is respected over process.cwd()", () => {
  const project = makeProject("**last_tick:** 2026-01-01\n");
  const elsewhere = makeProject(null);
  try {
    const r = run({ cwd: elsewhere, input: JSON.stringify({ cwd: project }) });
    assert.equal(r.status, 0);
    const out = JSON.parse(r.stdout);
    assert.match(out.hookSpecificOutput.additionalContext, /last tick: 2026-01-01/);
  } finally {
    rmSync(project, { recursive: true, force: true });
    rmSync(elsewhere, { recursive: true, force: true });
  }
});

test("empty stdin that stays open does not hang", () => {
  const dir = makeProject("**last_tick:** 2026-01-01\n");
  try {
    const start = Date.now();
    // Child inherits an open pipe that never closes: simulates no stdin EOF.
    const r = spawnSync(
      process.execPath,
      ["-e", `
        const { spawn } = require("node:child_process");
        const c = spawn(process.execPath, [${JSON.stringify(SCRIPT)}], { cwd: ${JSON.stringify(dir)}, stdio: ["pipe", "pipe", "inherit"] });
        let out = "";
        c.stdout.on("data", d => out += d);
        c.on("exit", code => { process.stdout.write(JSON.stringify({ code, out })); process.exit(0); });
      `],
      { encoding: "utf8", timeout: 8000 }
    );
    const elapsed = Date.now() - start;
    assert.equal(r.status, 0);
    const { code, out } = JSON.parse(r.stdout);
    assert.equal(code, 0);
    assert.match(JSON.parse(out).hookSpecificOutput.additionalContext, /overdue/);
    assert.ok(elapsed < 5000, `took ${elapsed}ms`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
