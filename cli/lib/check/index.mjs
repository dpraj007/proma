// proma check: run every rule group over a loaded project model.
import { buildContext } from './context.mjs';
import { internalFinding, sortFindings, strictify, tally } from './finding.mjs';
import { missingFiles, unreadableFiles, missingRegistered, archiveNames, adrFiles } from './files.mjs';
import { parserErrors, sectionHeadings, placement, extensionIds, unregisteredPrefixes, registry } from './structure.mjs';
import { badIds, provisionalIds, duplicateIds } from './ids.mjs';
import { recordRules } from './records.mjs';
import { blockedBy, danglingRefs, epicClosure, transitions } from './refs.mjs';
import { frontmatter, flags, handoff, stateBudget, protocolSkew } from './state.mjs';
import { agentsBlock, logLines, staleViews } from './meta.mjs';
import { secrets } from './secrets.mjs';

/** Rule groups in run order. A group is `(ctx) => finding[]`; a crash is isolated to its group. */
export const GROUPS = Object.freeze({
  missingFiles, unreadableFiles, missingRegistered, archiveNames, adrFiles,
  parserErrors, sectionHeadings, placement, extensionIds, unregisteredPrefixes, registry,
  badIds, provisionalIds, duplicateIds,
  recordRules, blockedBy, danglingRefs, epicClosure, transitions,
  frontmatter, flags, handoff, stateBudget, protocolSkew,
  agentsBlock, logLines, staleViews, secrets,
});

function runGroup(name, group, ctx) {
  try {
    return group(ctx);
  } catch (err) {
    return [internalFinding(name, err)];
  }
}

/**
 * Check a project model. `opts`: { strict, prev (a previous model, enables illegal-transition),
 * onDefaultBranch (default true; provisional-id only fires on the default branch) }.
 * Never throws: a crash in one rule group becomes an `internal-error` finding.
 * @returns {{ ok:boolean, errors:number, warnings:number, findings:object[] }}
 */
export function checkProject(model, opts = {}) {
  let ctx;
  try {
    ctx = buildContext(model, opts);
  } catch (err) {
    const findings = [internalFinding('context', err)];
    return { ok: false, ...tally(findings), findings };
  }
  const raw = Object.entries(GROUPS).flatMap(([name, group]) => runGroup(name, group, ctx));
  const sorted = sortFindings(raw);
  const findings = opts.strict ? sortFindings(strictify(sorted)) : sorted;
  const counts = tally(findings);
  return { ok: counts.errors === 0, ...counts, findings };
}
