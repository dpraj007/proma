// `proma upgrade` planning (PROTOCOL §21): refuse a v1 project, a newer protocol and
// any `proma check` error, then re-vendor PROTOCOL.md, refresh the AGENTS.md block
// and bump `protocol:` for an older MINOR. Never downgrades, never commits.
import { PATHS, parseVersion } from './spec.mjs';
import { checkProject } from './check/index.mjs';
import { parseFrontmatter, updateFrontmatter } from './frontmatter.mjs';
import { TOOL, skewError } from './guard.mjs';
import { serializeText } from './text.mjs';
import { agentsChanges, mergeChanges, NO_CHANGES } from './inject.mjs';
import { readIf, vendoredProtocol } from './init.mjs';
import { loadProject } from './project.mjs';

const MARKER_RE = /^<!-- proma-protocol: (\S+) -->/;

/** check findings that upgrade repairs itself (the vendored copy, the block) or that are derived (views). */
const repaired = (f) => f.rule === 'block-missing' || f.rule === 'stale-view'
  || (f.rule === 'missing-file' && (f.file === PATHS.protocol || f.file === PATHS.agents));

function versionCheck(state, vendored, tool) {
  const fm = parseFrontmatter(state.text);
  if (!Object.hasOwn(fm.values, 'protocol')) {
    return { error: `${PATHS.state} has no \`protocol:\` frontmatter, so this is a v1 project. Run \`proma migrate\` first.` };
  }
  const version = parseVersion(fm.values.protocol);
  if (!version) return { error: `${PATHS.state} has an invalid protocol "${fm.values.protocol}" (expected MAJOR.MINOR).` };
  const marker = vendored ? MARKER_RE.exec(vendored.text) : null;
  const vendoredVersion = marker ? parseVersion(marker[1]) : null;
  const error = skewError(PATHS.state, version, tool) ?? (vendoredVersion ? skewError(PATHS.protocol, vendoredVersion, tool) : null);
  return error ? { error } : { version };
}

/** Refuse while `check` reports errors that upgrade would not repair (§21: upgrade runs check first). */
function checkError(root) {
  const errors = checkProject(loadProject(root)).findings.filter((f) => f.severity === 'error' && !repaired(f));
  if (errors.length === 0) return null;
  const list = errors.slice(0, 10).map((f) => `  ${f.file}:${f.line}: ${f.rule}: ${f.message}`).join('\n');
  const more = errors.length > 10 ? `\n  ... and ${errors.length - 10} more` : '';
  return `proma check reports ${errors.length} error(s); fix them first (run \`proma check\`). Nothing was changed.\n${list}${more}`;
}

function protocolChanges(vendored) {
  const next = vendoredProtocol();
  if (vendored && serializeText(vendored) === next.content) return NO_CHANGES;
  return { ...NO_CHANGES, files: [next] };
}

function stateBump(state, version, tool) {
  if (version.minor >= tool.minor) return NO_CHANGES;
  const text = updateFrontmatter(state.text, { protocol: tool.version });
  return { ...NO_CHANGES, files: [{ path: PATHS.state, content: serializeText({ ...state, text }) }] };
}

/**
 * Plan `proma upgrade` for the project in `root`. `tool` is injectable for tests.
 * Returns { error } or a change set { files, warnings, notes, executable, removeDirs }.
 */
export function planUpgrade(root, opts, tool = TOOL) {
  const state = readIf(root, PATHS.state);
  if (!state) return { error: `${PATHS.state} not found: this is not a ProMa project. Run \`proma init\` first.` };
  const vendored = readIf(root, PATHS.protocol);
  const checked = versionCheck(state, vendored, tool);
  if (checked.error) return { error: checked.error };
  const failed = checkError(root);
  if (failed) return { error: failed };
  const merged = mergeChanges(
    protocolChanges(vendored),
    agentsChanges(readIf(root, PATHS.agents)),
    stateBump(state, checked.version, tool),
  );
  return { ...merged, executable: [], removeDirs: [] };
}
