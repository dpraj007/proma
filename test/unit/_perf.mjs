// Timing budgets for tests (not a test file: the runner only picks up *.test.mjs).
// Absolute time bounds fail on slow machines and loaded CI runners, so every timing assertion goes
// through budget(): CI sets PROMA_PERF_SCALE (e.g. 4) to stretch all of them at once.
import { spawnSync } from 'node:child_process';

/** `ms` stretched by the PROMA_PERF_SCALE environment variable (default 1; invalid values count as 1). */
export function budget(ms) {
  const scale = Number(process.env.PROMA_PERF_SCALE || 1);
  return ms * (Number.isFinite(scale) && scale > 0 ? scale : 1);
}

/** Bare `node` startup on this machine, best of n: the yardstick for a command's own cost. */
export function nodeStartupMs(n = 5) {
  const runs = [];
  for (let i = 0; i < n; i += 1) {
    const t = performance.now();
    spawnSync(process.execPath, ['-e', '0']);
    runs.push(performance.now() - t);
  }
  return Math.min(...runs);
}
