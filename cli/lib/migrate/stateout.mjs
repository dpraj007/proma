// STATE.md for protocol 2: validated pointers, Flags, Handoff, Unmigrated.
import { PATHS, PROTOCOL_VERSION, compareIds } from '../spec.mjs';
import { serializeFrontmatter } from '../frontmatter.mjs';
import { field, withNote } from './draft.mjs';
import { allDrafts, isTerminal } from './reconcile.mjs';
import { rep, mergeReports, emptyReport } from './util.mjs';

const lowestOpenEpic = (m) => [...m.epics].filter((e) => field(e, 'status') !== 'closed').sort((a, b) => compareIds(a.id, b.id))[0];

function pointers(m, meta) {
  const epic = m.epics.find((e) => e.id === meta.current_epic && field(e, 'status') !== 'closed');
  const task = m.tasks.find((t) => t.id === meta.current_task && !isTerminal(t));
  return {
    epic: epic ? epic.id : (lowestOpenEpic(m)?.id ?? 'none'),
    task: task ? task.id : 'none',
    epicChanged: meta.current_epic !== 'none' && !epic,
    taskChanged: meta.current_task !== 'none' && !task,
  };
}

/** Add `v1 started` notes: the current task's date moves to task_started when STATE had none. */
function startedNotes(m, current, started) {
  const fix = (t) => {
    if (!t.meta?.startedText) return t;
    const same = t.id === current && t.meta.started === started;
    return same ? t : withNote(t, `v1 started: ${t.meta.startedText}`);
  };
  return { ...m, tasks: m.tasks.map(fix) };
}

/**
 * Settle STATE against the reconciled model.
 * Returns { m, meta, flags, log, report } with validated frontmatter values.
 */
export function settleState(m, st, ctx) {
  const p = pointers(m, st.meta);
  const taskDraft = m.tasks.find((t) => t.id === p.task);
  const started = p.task === 'none' ? 'none' : (st.meta.task_started !== 'none' ? st.meta.task_started : (taskDraft?.meta?.started ?? 'none'));
  const ids = new Set(allDrafts(m).map((d) => d.id));
  const kept = st.flags.filter((f) => ids.has(f.id));
  const lost = st.flags.filter((f) => !ids.has(f.id));
  const repairs = [
    ...(p.epicChanged ? [`STATE current_epic ${st.meta.current_epic} is not an open epic after migration; set to ${p.epic}`] : []),
    ...(p.taskChanged ? [`STATE current_task ${st.meta.current_task} is not a live, unfinished task after migration; set to none`] : []),
    ...lost.map((f) => `STATE flag (${f.color}) names no record: ${f.id} — ${f.reason}`),
  ];
  const meta = { ...st.meta, current_epic: p.epic, current_task: p.task, task_started: started };
  const log = repairs.map((text) => ({ date: st.meta.last_tick, text }));
  const report = mergeReports(...repairs.map((r) => rep('warnings', 'STATE.md', r)), emptyReport());
  return { m: startedNotes(m, p.task, started), meta, flags: kept, log, report };
}

const blockText = (blocks) => blocks.map((b) => b.join('\n')).join('\n\n');

/** The STATE.md text (LF) for the settled values. */
export function renderState({ project, meta, flags, unmigrated, agent, next }) {
  const fm = serializeFrontmatter([
    { key: 'protocol', value: PROTOCOL_VERSION },
    { key: 'project', value: project },
    { key: 'current_epic', value: meta.current_epic },
    { key: 'current_task', value: meta.current_task },
    { key: 'task_started', value: meta.task_started },
    { key: 'last_tick', value: meta.last_tick },
    { key: 'tick_count', value: meta.tick_count },
    { key: 'last_agent', value: agent },
  ]);
  const flagLines = flags.length
    ? [...flags].sort((a, b) => (a.color === b.color ? compareIds(a.id, b.id) : a.color === 'red' ? -1 : 1)).map((f) => `- ${f.color}: ${f.id} — ${f.reason}`)
    : ['- none'];
  const parts = [
    fm.trimEnd(), `# STATE — ${project}`, '', '## Flags', ...flagLines, '', '## Handoff',
    `- agent: ${agent}`, `- task: ${meta.current_task}`, '- state: clean', `- next: ${next}`,
    '- uncommitted: proma/ was migrated from protocol 1.x and is not committed',
  ];
  const tail = unmigrated.length
    ? ['', '## Unmigrated', '', 'STATE content from protocol 1.x that proma migrate could not map (PROTOCOL Appendix B). Review it, then delete this section.', '', blockText(unmigrated)]
    : [];
  return `${[...parts, ...tail].join('\n')}\n`;
}

export const STATE_PATH = PATHS.state;
