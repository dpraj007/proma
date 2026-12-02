// `proma upgrade` planning (PROTOCOL §21): re-vendor PROTOCOL.md, refresh the
// AGENTS.md block, bump `protocol:` for an older MINOR. It refuses a v1
// project, a newer MAJOR and never downgrades. (Running `check` before the
// bump, §21, is wired in the CLI once the check command exists.)
import { PATHS, PROTOCOL_VERSION, PROTOCOL_MAJOR, PROTOCOL_MINOR, parseVersion } from './spec.mjs';
import { parseFrontmatter, updateFrontmatter } from './frontmatter.mjs';
import { serializeText } from './text.mjs';
import { agentsChanges, mergeChanges, NO_CHANGES } from './inject.mjs';
import { readIf, vendoredProtocol } from './init.mjs';

const TOOL = Object.freeze({ version: PROTOCOL_VERSION, major: PROTOCOL_MAJOR, minor: PROTOCOL_MINOR });
const MARKER_RE = /^<!-- proma-protocol: (\S+) -->/;

/** Compare a project protocol `{ major, minor }` with the tool; returns an error message or null. */
function skewError(what, version, tool) {
  if (version.major > tool.major) return `${what} says protocol ${version.major}.${version.minor}, which is newer than this tool (${tool.version}). Update proma-cli; nothing was changed.`;
  if (version.major < tool.major) return `${what} says protocol ${version.major}.${version.minor}, older than this tool (${tool.version}) across a MAJOR change. Run \`proma migrate\`.`;
  if (version.minor > tool.minor) return `${what} says protocol ${version.major}.${version.minor}, newer than this tool (${tool.version}); not downgrading. Update proma-cli.`;
  return null;
}

function checkProject(state, vendored, tool) {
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
  const checked = checkProject(state, vendored, tool);
  if (checked.error) return { error: checked.error };
  const merged = mergeChanges(
    protocolChanges(vendored),
    agentsChanges(readIf(root, PATHS.agents)),
    stateBump(state, checked.version, tool),
  );
  return { ...merged, executable: [], removeDirs: [] };
}
