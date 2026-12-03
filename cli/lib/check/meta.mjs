// Project-wide rules outside the record files: AGENTS.md block, LOG grammar, derived views.
import { PATHS, BUDGETS, LOG_EVENTS, AGENT_ID_RE, AGENT_UNKNOWN } from '../spec.mjs';
import { isValidDate } from '../clock.mjs';
import { renderViews } from '../render.mjs';
import { finding } from './finding.mjs';

/** block-missing and budget-agents-block (§2, §19). */
export function agentsBlock({ model }) {
  const a = model.agentsMd;
  if (!a) return [];
  if (a.blockLine === null || a.blockVersion !== '2') {
    return [finding('block-missing', PATHS.agents, 0, 'no block: AGENTS.md has no PROMA:START v2 block')];
  }
  return a.blockStartByte > BUDGETS.agentsBlockStartBytes
    ? [finding('budget-agents-block', PATHS.agents, 0, `PROMA block starts at byte ${a.blockStartByte} (limit ${BUDGETS.agentsBlockStartBytes})`)]
    : [];
}

function logLine({ line, text, parsed }) {
  const file = PATHS.log;
  if (!parsed) return [finding('log-malformed', file, line, text)];
  const bad = [
    ...(isValidDate(parsed.date) ? [] : [`invalid date ${parsed.date}`]),
    ...(LOG_EVENTS.includes(parsed.event) ? [] : [`unknown event ${parsed.event}`]),
  ];
  const agentOk = parsed.agent === AGENT_UNKNOWN || AGENT_ID_RE.test(parsed.agent);
  return [
    ...(bad.length ? [finding('log-malformed', file, line, `${bad.join(', ')}: ${text}`)] : []),
    ...(agentOk ? [] : [finding('bad-agent', file, line, parsed.agent)]),
  ];
}

/** log-malformed (§14) and bad-agent on LOG lines (§15). */
export function logLines({ model }) {
  return model.log.lines.flatMap(logLine);
}

/** stale-view (§13): the committed views must equal a fresh render. */
export function staleViews({ model }) {
  const fresh = renderViews(model);
  return [['todo', PATHS.todo, 'TODO.md'], ['progress', PATHS.progress, 'PROGRESS.md']].flatMap(([key, path, name]) => {
    const file = model.views[key];
    if (!file) return [finding('stale-view', path, 0, `${name} is missing; run proma render`)];
    return file.text === fresh[key] ? [] : [finding('stale-view', path, 0, `${name} differs from a fresh render; run proma render`)];
  });
}
