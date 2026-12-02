// Instruction files: the v1 PROMA block moves from CLAUDE.md to AGENTS.md
// through the shared inject helpers; hand-edited block lines are kept
// (PROTOCOL Appendix B, "Files"; PROTOCOL §2, §16).
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { PATHS, GITATTRIBUTES_LINE } from '../spec.mjs';
import { readTextIfExists, serializeText } from '../text.mjs';
import { GITIGNORE_PATH, GITIGNORE_LINE, ignoresBackups } from '../fsx-backup.mjs';
import {
  findBlock, agentsChanges, importChanges, mergeChanges, appendLine, NO_CHANGES,
} from '../inject.mjs';
import { V1_BLOCK_LINES, normaliseBlockLine } from './v1-block.mjs';
import { rep, mergeReports, emptyReport } from './util.mjs';

const readIf = (root, rel) => readTextIfExists(join(root, ...rel.split('/')));
const isDir = (root, rel) => {
  try { return statSync(join(root, ...rel.split('/'))).isDirectory(); } catch { return false; }
};

/** Lines of a v1 block (text between the sentinels) that the stock v1 plugin did not write. */
export function customBlockLines(text) {
  const found = findBlock(text);
  if (!found || found.version !== null || found.unterminated) return [];
  return text.slice(found.start, found.end).split('\n')
    .filter((l) => l.trim() !== '' && !V1_BLOCK_LINES.has(normaliseBlockLine(l)));
}

const SECTION_TITLE = '## ProMa v1 local rules (moved from the v1 block)';

/** Text appended to AGENTS.md for hand-edited v1 lines. */
export function localRulesSection(lines) {
  return [
    '', SECTION_TITLE, '',
    '<!-- These lines differed from the stock v1 block. `proma migrate` moved them here. Review them against proma/PROTOCOL.md and delete what no longer applies. -->',
    ...lines, '',
  ].join('\n');
}

function withLocalRules(changes, lines) {
  if (lines.length === 0) return { changes, kept: false };
  const target = changes.files.find((f) => f.path === PATHS.agents);
  if (!target) return { changes, kept: false };
  const eol = target.content.includes('\r\n') ? '\r\n' : '\n';
  const body = target.content.endsWith('\n') ? target.content : `${target.content}${eol}`;
  const chunk = localRulesSection(lines);
  const content = body + (eol === '\r\n' ? chunk.replace(/\n/g, '\r\n') : chunk);
  return { changes: { ...changes, files: changes.files.map((f) => (f === target ? { ...f, content } : f)) }, kept: true };
}

/** Append each `[line, isPresent]` whose isPresent(text) is false to `rel`; NO_CHANGES when all are present. */
function ensureLines(root, rel, wanted) {
  const file = readIf(root, rel);
  const text = wanted.reduce((acc, [line, isPresent]) => (isPresent(acc) ? acc : appendLine(acc, line)), file ? file.text : '');
  if (file && text === file.text) return NO_CHANGES;
  const base = file ?? { eol: '\n', bom: false };
  return { ...NO_CHANGES, files: [{ path: rel, content: serializeText({ ...base, text }) }] };
}

const hasLine = (line) => (text) => text.split('\n').some((l) => l.trim() === line);
const V1_BACKUP_IGNORE = 'proma/.v1-backup-*/';
const V1_BACKUP_FORMS = new Set([V1_BACKUP_IGNORE, '/proma/.v1-backup-*/', 'proma/.v1-backup-*', '/proma/.v1-backup-*']);
const ignoresV1Backups = (text) => text.split('\n').some((l) => V1_BACKUP_FORMS.has(l.trim()));

const gitattributes = (root) => ensureLines(root, PATHS.gitattributes, [[GITATTRIBUTES_LINE, hasLine(GITATTRIBUTES_LINE)]]);

/** Keep proma/.backup/ (writeAll originals) and proma/.v1-backup-<date>/ (the full v1 copy) out of commits. */
const gitignore = (root) => ensureLines(root, GITIGNORE_PATH, [[GITIGNORE_LINE, ignoresBackups], [V1_BACKUP_IGNORE, ignoresV1Backups]]);

/**
 * Plan the instruction-file changes. Returns { files, warnings, notes, report }.
 * `env` decides whether a missing CLAUDE.md is created (Claude Code in use).
 */
export function instructionChanges(root, env = {}) {
  const agentsFile = readIf(root, PATHS.agents);
  const claudeFile = readIf(root, PATHS.claude);
  const custom = [...(claudeFile ? customBlockLines(claudeFile.text) : []), ...(agentsFile ? customBlockLines(agentsFile.text) : [])];
  const wantClaude = isDir(root, '.claude') || Boolean(env.CLAUDECODE);
  const agents = withLocalRules(agentsChanges(agentsFile), custom);
  const merged = mergeChanges(agents.changes, importChanges(PATHS.claude, claudeFile, wantClaude), gitattributes(root), gitignore(root));
  const v1 = [claudeFile, agentsFile].some((f) => f && findBlock(f.text)?.version === null);
  const report = mergeReports(
    v1 ? rep('mapped', 'CLAUDE.md', 'v1 PROMA block replaced by @AGENTS.md; the v2 block is in AGENTS.md (original kept in the proma .backup folder)') : emptyReport(),
    agents.kept ? rep('notes', 'AGENTS.md', `${custom.length} hand-edited v1 block line(s) kept under "${SECTION_TITLE}"`) : emptyReport(),
    custom.length > 0 && !agents.kept ? rep('warnings', 'AGENTS.md', `${custom.length} hand-edited v1 block line(s) could not be moved; see the CLAUDE.md copy in the proma .backup folder`) : emptyReport(),
    ...merged.notes.map((n) => rep('notes', 'AGENTS.md', n)),
  );
  return { ...merged, report };
}
