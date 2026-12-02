// Write-safety regressions for tick: malformed terminal records, unreadable files, agent ids, output hygiene.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import tick from '../../cli/commands/tick.mjs';
import { planTick } from '../../cli/lib/tick.mjs';
import { loadProject } from '../../cli/lib/project.mjs';
import { fixture, tempCopy } from './_helpers.mjs';

const io = (cwd, env = {}) => {
  const out = [];
  const err = [];
  return { io: { cwd, env: { PROMA_TODAY: '2026-12-09', ...env }, stdout: (s) => out.push(s), stderr: (s) => err.push(s) }, out, err };
};
const read = (dir, rel) => readFileSync(join(dir, ...rel.split('/')), 'utf8');
const write = (dir, rel, text) => writeFileSync(join(dir, ...rel.split('/')), text);

test('a malformed terminal record is skipped with a note and tick keeps going (finding 4)', async () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  try {
    const backlog = read(dir, 'proma/BACKLOG.md').replace('- outcome: Frame v1 frozen; layout documented in docs/packet.md.', '- outcome: ok\n- Bad Field Line');
    write(dir, 'proma/BACKLOG.md', backlog);
    const run = io(dir);
    assert.equal(await tick.run([], run.io), 0, run.err.join(''));
    const out = run.out.join('');
    assert.match(out, /warning: TASK-003 is terminal but malformed/);
    assert.match(read(dir, 'proma/BACKLOG.md'), /### TASK-003 —/, 'the bad record stays in place');
    assert.match(out, /archived: TASK-008/, 'other records still move');
    assert.match(read(dir, 'proma/STATE.md'), /last_tick: 2026-12-09/);
  } finally { cleanup(); }
});

test('planTick names the malformed record in notes only once and does not throw', () => {
  const { dir, cleanup } = tempCopy(fixture('v2-valid'));
  try {
    write(dir, 'proma/BACKLOG.md', read(dir, 'proma/BACKLOG.md').replace('- opened: 2026-11-19\n', '- opened: 2026-11-19\n- nonsense line\n'));
    const plan = planTick(loadProject(dir), '2026-12-09', { agent: 'test/agent' });
    assert.equal(plan.summary.split('TASK-003 is terminal but malformed').length, 2);
  } finally { cleanup(); }
});
