// Instruction-file injection (PROTOCOL §2, §19; plan "Injection rules").
// Pure string functions that plan the AGENTS.md block and the `@AGENTS.md`
// import line, plus small change-set builders that turn a plan into the
// `{ path, content }` entries `writeAll` takes. Nothing here touches the disk
// except reading the shipped block and the known-block hashes.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BLOCK, BUDGETS, PATHS } from './spec.mjs';
import { serializeText, normalizeEol } from './text.mjs';
import { linkInfo, sameFile } from './fsx-safe.mjs';
import { liveMask } from './records.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
/** The shipped `spec/` directory (resolved from this file, not the cwd). */
export const SPEC_DIR = join(HERE, '..', '..', 'spec');
const KNOWN_PATH = join(HERE, 'known-blocks.json');

export const IMPORT_LINE = '@AGENTS.md';
const H1_RE = /^# \S/;

/** The shipped instruction block as LF text without a trailing newline. */
export function shippedBlock() {
  return normalizeEol(readFileSync(join(SPEC_DIR, 'agents-block.md'), 'utf8')).trimEnd();
}

/** SHA-256 (hex) of a block, ignoring EOL style and trailing whitespace. */
export function blockHash(text) {
  return createHash('sha256').update(normalizeEol(text).trimEnd()).digest('hex');
}

/** Hashes of every block this tool has ever shipped (cli/lib/known-blocks.json). */
export function knownHashes() {
  const data = JSON.parse(readFileSync(KNOWN_PATH, 'utf8'));
  return new Set(data.blocks.map((b) => b.sha256));
}

const START_PREFIX = '<!-- PROMA:START';
const START_SUFFIX = ' -->';

/** A line without its trailing spaces and tabs (a reverse scan, no regex). */
function trimBlanks(line) {
  let end = line.length;
  while (end > 0 && (line[end - 1] === ' ' || line[end - 1] === '\t')) end -= 1;
  return end === line.length ? line : line.slice(0, end);
}

/** The version digits of a START sentinel line, null for the v1 sentinel, undefined when it is no sentinel. */
function startVersion(line) {
  const t = trimBlanks(line);
  if (!t.startsWith(START_PREFIX) || !t.endsWith(START_SUFFIX) || t.length < START_PREFIX.length + START_SUFFIX.length) return undefined;
  const middle = t.slice(START_PREFIX.length, t.length - START_SUFFIX.length);
  if (middle === '') return null;
  const digits = middle.slice(2);
  if (!middle.startsWith(' v') || digits === '') return undefined;
  for (let i = 0; i < digits.length; i += 1) if (digits[i] < '0' || digits[i] > '9') return undefined;
  return digits;
}

/**
 * Locate the first PROMA block (v1 `<!-- PROMA:START -->` or `v2`) in LF text.
 * Returns null, or { start, end, version, unterminated }: offsets into `text`
 * (`end` is exclusive, after the END sentinel, or -1 when unterminated);
 * `version` is the digits after `v`, or null for the v1 sentinel.
 * Scans line by line (linear on any input).
 */
export function findBlock(text) {
  let at = 0;
  let start = -1;
  let version = null;
  while (at <= text.length) {
    const stop = text.indexOf('\n', at);
    const lineEnd = stop < 0 ? text.length : stop;
    const line = text.slice(at, lineEnd);
    if (start < 0) {
      const v = startVersion(line);
      if (v !== undefined) { start = at; version = v; }
    } else if (trimBlanks(line) === BLOCK.end) {
      return { start, end: at + BLOCK.end.length, version, unterminated: false };
    }
    if (stop < 0) break;
    at = stop + 1;
  }
  return start < 0 ? null : { start, end: -1, version, unterminated: true };
}

const splice = (text, found, replacement) => text.slice(0, found.start) + replacement + text.slice(found.end);
const serialize = (file, text) => serializeText({ text, eol: file.eol, bom: file.bom });

function insertBlock(text, block) {
  const lines = text.split('\n');
  const afterH1 = H1_RE.test(lines[0]) ? (lines[1] === '' && lines.length > 2 ? 2 : 1) : 0;
  const head = afterH1 === 0 ? '' : `${lines.slice(0, afterH1).join('\n')}\n`;
  const rest = lines.slice(afterH1).join('\n');
  return `${head}${block}\n${rest === '' ? '' : `\n${rest}`}`;
}

function budgetWarnings(file, text) {
  const found = findBlock(text);
  if (!found) return [];
  const bytes = Buffer.byteLength(serialize(file, text.slice(0, found.start)), 'utf8');
  if (bytes <= BUDGETS.agentsBlockStartBytes) return [];
  return [`AGENTS.md: the ProMa block starts at byte ${bytes}, after the first 20 KiB. Codex reads only the first 32 KiB of project docs; move the block nearer the top.`];
}

const outcome = (action, file, text, warnings = []) => ({
  action,
  content: serialize(file, text),
  warnings: [...budgetWarnings(file, text), ...warnings],
});
const untouched = (action, warnings = [], extra = {}) => ({ action, content: null, warnings, ...extra });

/**
 * Plan the AGENTS.md change. `file` is a readText() result or null.
 * Returns { action, content, warnings, proposed? }:
 *  - 'create' | 'insert' | 'replace': `content` is the full new file
 *  - 'noop': the block already equals the shipped one
 *  - 'conflict': a hand-edited v2 block; `proposed` is the file with the shipped block swapped in
 *  - 'skip': an unterminated or newer-version block, left alone
 */
export function planAgents(file, { block = shippedBlock(), known = knownHashes() } = {}) {
  if (!file) return { action: 'create', content: `${block}\n`, warnings: [] };
  const found = findBlock(file.text);
  if (!found) return outcome('insert', file, insertBlock(file.text, block));
  if (found.unterminated) return untouched('skip', [`AGENTS.md: unterminated PROMA block (no ${BLOCK.end}); left untouched, fix it by hand.`]);
  if (found.version !== null && found.version !== '2') {
    return untouched('skip', [`AGENTS.md: PROMA block v${found.version} is newer than this tool understands; left untouched.`]);
  }
  const current = file.text.slice(found.start, found.end);
  if (found.version === null || (known.has(blockHash(current)) && current !== block)) {
    return outcome('replace', file, splice(file.text, found, block));
  }
  if (current === block) return { ...untouched('noop'), warnings: budgetWarnings(file, file.text) };
  return untouched('conflict', budgetWarnings(file, file.text), { proposed: serialize(file, splice(file.text, found, block)) });
}

// A block at the end of the file, set off from user prose by one blank line
// (but not the "# H1 + blank" head that insertBlock itself produces).
const isLoneBlankBefore = (head) => /[^\n]\n\n$/.test(head) && !/^# [^\n]*\n\n$/.test(head);

/**
 * Remove the PROMA block from LF text together with the one blank line that
 * separated it from the next paragraph (the inverse of the insert). Returns
 * the new text, or null when there is no complete block.
 */
export function removeBlock(text) {
  const found = findBlock(text);
  if (!found || found.unterminated) return null;
  let { start, end } = found;
  if (text[end] === '\n') end += 1;
  if (text[end] === '\n') end += 1;
  else if (end >= text.length && isLoneBlankBefore(text.slice(0, start))) start -= 1;
  return text.slice(0, start) + text.slice(end);
}

// --- single-line helpers (CLAUDE.md, GEMINI.md, .gitattributes) --------------

/** True when a line of `text` outside code fences and HTML comments is exactly `@AGENTS.md`. */
export const hasImportLine = (text) => {
  const lines = text.split('\n');
  const live = liveMask(lines);
  return lines.some((l, i) => live[i] && l.trim() === IMPORT_LINE);
};

/** Append `line`, matching the file's final-newline style so removeLine is its exact inverse. */
export function appendLine(text, line) {
  if (text === '' || text.endsWith('\n')) return `${text}${line}\n`;
  return `${text}\n${line}`;
}

/** Drop every line equal (after trim) to `line`, except lines inside code fences or HTML comments. */
export function removeLine(text, line) {
  const lines = text.split('\n');
  const live = liveMask(lines);
  return lines.filter((l, i) => !(live[i] && l.trim() === line)).join('\n');
}

/**
 * Plan the `@AGENTS.md` import for CLAUDE.md or GEMINI.md.
 * Actions: 'create' (only when `create`), 'append', 'replace' (a PROMA block
 * becomes the single line), 'noop', 'skip' (absent file, `create` false).
 * `added` is true when this run introduces the `@AGENTS.md` line (uninstall removes only those).
 */
export function planImport(file, { create }) {
  if (!file) return create ? { action: 'create', content: `${IMPORT_LINE}\n`, warnings: [], added: true } : untouched('skip');
  const found = findBlock(file.text);
  if (found && !found.unterminated) {
    const had = hasImportLine(file.text);
    const text = had ? removeBlock(file.text) : splice(file.text, found, IMPORT_LINE);
    return { action: 'replace', content: serialize(file, text), warnings: [], added: !had };
  }
  const warnings = found ? ['an unterminated PROMA block was left in place; remove it by hand.'] : [];
  if (hasImportLine(file.text)) return untouched('noop', warnings);
  return { action: 'append', content: serialize(file, appendLine(file.text, IMPORT_LINE)), warnings, added: true };
}

// --- change sets ---------------------------------------------------------------

/**
 * A change set is { files: [{ path, content, backup? }], warnings, notes, added }.
 * `backup: true` asks writeAll to copy the original into proma/.backup/ first;
 * `added` lists the install-record tokens the change would introduce (install-record.mjs).
 */
export const NO_CHANGES = Object.freeze({ files: [], warnings: [], notes: [], added: [] });

/** Concatenate change sets. */
export function mergeChanges(...sets) {
  return {
    files: sets.flatMap((s) => s.files),
    warnings: sets.flatMap((s) => s.warnings),
    notes: sets.flatMap((s) => s.notes),
    added: sets.flatMap((s) => s.added ?? []),
  };
}

/** A written file entry; an existing original is preserved under proma/.backup/ by writeAll. */
export const writeEntry = (path, content, existing) => ({ path, content, ...(existing ? { backup: true } : {}) });

const written = (path, file, plan) => ({
  ...NO_CHANGES,
  files: [writeEntry(path, plan.content, file)],
  warnings: plan.warnings,
});

/** Change set for AGENTS.md (see planAgents). */
export function agentsChanges(file, options) {
  const plan = planAgents(file, options);
  if (plan.action === 'conflict') {
    return {
      ...NO_CHANGES,
      files: [{ path: `${PATHS.agents}.proma-new`, content: plan.proposed }],
      warnings: plan.warnings,
      notes: [`${PATHS.agents} has a hand-edited ProMa block, so it was not overwritten. Review ${PATHS.agents}.proma-new and replace the block by hand (diff ${PATHS.agents} ${PATHS.agents}.proma-new).`],
    };
  }
  if (plan.content === null) return { ...NO_CHANGES, warnings: plan.warnings };
  return written(PATHS.agents, file, plan);
}

/**
 * Decide what to do with an import file that is a symlink (pure: `info` is fsx-safe linkInfo,
 * `toAgents` says whether it resolves to AGENTS.md). Returns null (a regular file, or a link
 * that is written through) or { note } / { warning } for a file that must be left alone.
 */
export function linkVerdict(path, info, toAgents) {
  if (!info.link) return null;
  if (toAgents) return { note: `${path} is a symlink to ${PATHS.agents}, so it already loads the ProMa block; left as it is.` };
  if (!info.inside) return { warning: `${path} is a symlink that leaves the project; left untouched. Add ${IMPORT_LINE} to its target by hand.` };
  return null;
}

/** linkVerdict for `path` under `root` (touches the disk). */
export function importLinkVerdict(root, path) {
  return linkVerdict(path, linkInfo(root, path), sameFile(root, path, PATHS.agents));
}

/** Change set for an `@AGENTS.md` import file (CLAUDE.md or GEMINI.md). */
export function importChanges(path, file, create) {
  const plan = planImport(file, { create });
  if (plan.content === null) return { ...NO_CHANGES, warnings: plan.warnings.map((w) => `${path}: ${w}`) };
  return { ...written(path, file, plan), warnings: plan.warnings.map((w) => `${path}: ${w}`), added: plan.added ? [`import:${path}`] : [] };
}

/** The vendored copy of the protocol: LF text, as written to proma/PROTOCOL.md. */
export const vendoredProtocol = () => ({ path: PATHS.protocol, content: normalizeEol(readFileSync(join(SPEC_DIR, 'PROTOCOL.md'), 'utf8')) });
