// Protocol-skew guard (PROTOCOL §21) shared by every command that writes proma/.
// A tool MUST NOT write when STATE's `protocol:` is unparseable, from another
// MAJOR, or a newer MINOR than the tool, nor when the vendored PROTOCOL.md marker
// is. An older MINOR is fine (a warning at most); `upgrade` bumps it.
import { PromaError } from './errors.mjs';
import {
  PATHS, PROTOCOL_VERSION, PROTOCOL_MAJOR, PROTOCOL_MINOR, parseVersion,
} from './spec.mjs';

/** The protocol version this tool speaks (injectable in tests). */
export const TOOL = Object.freeze({ version: PROTOCOL_VERSION, major: PROTOCOL_MAJOR, minor: PROTOCOL_MINOR });

/**
 * Compare a `{ major, minor }` read from `what` (a file path) with the tool.
 * Returns an error message, or null when the tool may write.
 */
export function skewError(what, version, tool = TOOL) {
  const seen = `${version.major}.${version.minor}`;
  if (version.major > tool.major) return `${what} says protocol ${seen}, which is newer than this tool (${tool.version}). Update proma-cli; nothing was changed.`;
  if (version.major < tool.major) return `${what} says protocol ${seen}, older than this tool (${tool.version}) across a MAJOR change. Run \`proma migrate\`.`;
  if (version.minor > tool.minor) return `${what} says protocol ${seen}, newer than this tool (${tool.version}); not downgrading. Update proma-cli.`;
  return null;
}

/** Problem with the `protocol:` value of STATE.md; a missing key is not one (self-heal adds it). */
function stateProblem(model, tool) {
  const values = model.state?.frontmatter.values;
  if (!values || !Object.hasOwn(values, 'protocol')) return null;
  const version = parseVersion(values.protocol);
  if (!version) return `${PATHS.state} has an invalid protocol "${values.protocol}" (expected MAJOR.MINOR); fix it by hand. Nothing was changed.`;
  return skewError(PATHS.state, version, tool);
}

/** Problem with the vendored PROTOCOL.md marker; an absent or unparseable marker is left to `check`. */
function vendoredProblem(model, tool) {
  const version = model.protocol?.present ? parseVersion(model.protocol.version ?? '') : null;
  return version ? skewError(PATHS.protocol, version, tool) : null;
}

/** The first reason a write must be refused for `model`, or null. */
export function protocolProblem(model, tool = TOOL) {
  return stateProblem(model, tool) ?? vendoredProblem(model, tool);
}

/**
 * Throw PromaError E_SKEW when writing to this project would break section 21.
 * @param {object} model loadProject() result
 * @param {{version: string, major: number, minor: number}} [tool]
 */
export function assertWritable(model, tool = TOOL) {
  const problem = protocolProblem(model, tool);
  if (problem) throw new PromaError('E_SKEW', problem);
}
