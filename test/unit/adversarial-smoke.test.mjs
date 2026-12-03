// Combined adversarial smoke test: hostile project files through the real CLI, as child
// processes, for both the SessionStart hook and `proma check`. Each run must finish in 2 s.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO, fixture, tempCopy } from './_helpers.mjs';
import { budget } from './_perf.mjs';

const CLI = join(REPO, 'cli', 'proma.mjs');
const LIMIT_MS = budget(2000);

const ATTACKS = {
  'huge ## heading in STATE.md (200k spaces)': (dir) => {
    const p = join(dir, 'proma', 'STATE.md');
    writeFileSync(p, `${readFileSync(p, 'utf8')}\n## a${' '.repeat(200_000)}x\n`);
  },
  '60k ## sections in BACKLOG.md': (dir) => appendFileSync(join(dir, 'proma', 'BACKLOG.md'), `\n${'## s\n'.repeat(60_000)}`),
  'evil EXTENSIONS pattern with a matching ID': (dir) => {
    writeFileSync(join(dir, 'proma', 'EXTENSIONS.md'), '# E\n\n### XX — evil\n- file: xx.md\n- pattern: XX-(a+)+b\n');
    writeFileSync(join(dir, 'proma', 'xx.md'), `# x\n\n### XX-${'a'.repeat(34)}! — t\n- logged: 2026-12-01\n`);
  },
  '3 MB project file': (dir) => appendFileSync(join(dir, 'proma', 'observations.md'), `${`${'x'.repeat(99)}\n`.repeat(30_000)}`),
  '50 KB #### part heading, 200 KB JWT-ish log line': (dir) => {
    appendFileSync(join(dir, 'proma', 'BACKLOG.md'), `\n### TASK-900 — x\n- status: open\n\n#### a${' '.repeat(50_000)}x\n`);
    appendFileSync(join(dir, 'proma', 'LOG.md'), `\n- ${'eyJ-'.repeat(50_000)}\n`);
  },
};

// Best of three: the files of this suite run in parallel, so one run can be slowed by its neighbours.
function timedRun(dir, args) {
  let run = timedRunOnce(dir, args);
  for (let retry = 0; retry < 2 && run.ms >= LIMIT_MS; retry += 1) run = timedRunOnce(dir, args);
  return run;
}

function timedRunOnce(dir, args) {
  const started = process.hrtime.bigint();
  const r = spawnSync(process.execPath, [CLI, ...args], {
    cwd: dir, input: '', encoding: 'utf8', timeout: 10_000, maxBuffer: 1 << 28, env: { ...process.env, PROMA_TODAY: '2026-12-09' },
  });
  return { ...r, ms: Number(process.hrtime.bigint() - started) / 1e6 };
}

for (const [name, attack] of Object.entries(ATTACKS)) {
  test(`adversarial: ${name} (hook and check finish in under 2 s)`, () => {
    const t = tempCopy(fixture('v2-valid'));
    try {
      attack(t.dir);
      const hookRun = timedRun(t.dir, ['hook', 'session-start']);
      assert.equal(hookRun.status, 0, hookRun.stderr);
      assert.ok(hookRun.ms < LIMIT_MS, `hook took ${hookRun.ms.toFixed(0)} ms`);
      assert.match(JSON.parse(hookRun.stdout).hookSpecificOutput.additionalContext, /^ProMa: /);
      const checkRun = timedRun(t.dir, ['check']);
      assert.ok([0, 1].includes(checkRun.status), `check exit ${checkRun.status} ${checkRun.stderr}`);
      assert.ok(checkRun.ms < LIMIT_MS, `check took ${checkRun.ms.toFixed(0)} ms`);
    } finally {
      t.cleanup();
    }
  });
}
