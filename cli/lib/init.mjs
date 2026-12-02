// `proma init` planning: scaffold proma/ from the shipped templates and wire
// the instruction files. `planInit` reads the project directory and computes
// every file in memory; `applyPlan` writes them in one `writeAll` call.
import { readFileSync, existsSync, statSync, chmodSync, rmdirSync } from 'node:fs';
import { join, basename } from 'node:path';
import { parseArgs } from 'node:util';
import { PATHS, GITATTRIBUTES_LINE, AGENT_ID_RE, AGENT_UNKNOWN } from './spec.mjs';
import { PromaError } from './errors.mjs';
import { readTextIfExists, normalizeEol, serializeText } from './text.mjs';
import { writeAll, resolveInside } from './fsx.mjs';
import { today } from './clock.mjs';
import {
  SPEC_DIR, agentsChanges, importChanges, importLinkVerdict, mergeChanges, writeEntry, appendLine, NO_CHANGES,
} from './inject.mjs';
import { SETTINGS_PATH, mergeGemini, recordFromMerge } from './gemini-settings.mjs';
import {
  INSTALL_RECORD_PATH, parseInstallRecord, serializeInstallRecord, mergeRecord,
} from './install-record.mjs';
import { GITIGNORE_PATH, GITIGNORE_LINE, ignoresBackups } from './fsx-backup.mjs';
import { linkInfo } from './fsx-safe.mjs';
import { assertWritable } from './guard.mjs';
import { loadProject } from './project.mjs';

export const HOOK_PATH = '.git/hooks/pre-commit';
export const HOOK_CONTENT = '#!/bin/sh\n# Installed by `proma init --pre-commit`; `proma uninstall` removes it.\nnpx -y proma-cli check\n';
export const HOOK_SNIPPET = 'npx -y proma-cli check || exit 1';
const GEMINI_MD = 'GEMINI.md';
const TEMPLATE_PATHS = ['state', 'roadmap', 'backlog', 'inbox', 'log', 'extensions', 'todo', 'progress'].map((k) => PATHS[k]);

const toDisk = (root, rel) => join(root, ...rel.split('/'));
export const readIf = (root, rel) => readTextIfExists(toDisk(root, rel));
const isDir = (root, rel) => { try { return statSync(toDisk(root, rel)).isDirectory(); } catch { return false; } };
const lf = (path) => normalizeEol(readFileSync(path, 'utf8'));

/** Collapse whitespace and control characters into a single-line value. */
export const oneLine = (s) => String(s).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Validate the agent id from `--agent`, else PROMA_AGENT, else `unknown` (PROTOCOL §15). */
export function resolveAgent(flag, env) {
  const raw = oneLine(flag ?? env.PROMA_AGENT ?? AGENT_UNKNOWN);
  if (raw === AGENT_UNKNOWN || AGENT_ID_RE.test(raw)) return raw;
  throw new PromaError('E_ARGS', `invalid agent id "${raw}": expected <harness>/<model> (e.g. claude-code/opus-5.5) or "unknown"`);
}

/** The vendored copy of the protocol: LF text, as written to proma/PROTOCOL.md. */
export const vendoredProtocol = () => ({ path: PATHS.protocol, content: lf(join(SPEC_DIR, 'PROTOCOL.md')) });

function scaffoldFiles(vars) {
  const fill = (text) => text.replace(/\{\{(\w+)\}\}/g, (m, key) => (Object.hasOwn(vars, key) ? vars[key] : m));
  return TEMPLATE_PATHS.map((path) => ({ path, content: fill(lf(join(SPEC_DIR, 'templates', basename(path)))), backup: true }));
}

function gitattributesChanges(root) {
  const file = readIf(root, PATHS.gitattributes);
  if (file && file.text.split('\n').some((l) => l.trim() === GITATTRIBUTES_LINE)) return NO_CHANGES;
  const text = appendLine(file ? file.text : '', GITATTRIBUTES_LINE);
  const content = serializeText({ ...(file ?? { eol: '\n', bom: false }), text });
  return { ...NO_CHANGES, files: [{ path: PATHS.gitattributes, content }], added: ['gitattributes'] };
}

/** Import-file change set; a symlink to AGENTS.md (or out of the repo) is left alone with a note. */
function importFileChanges(root, path, wanted) {
  const verdict = importLinkVerdict(root, path);
  if (verdict) return { ...NO_CHANGES, notes: verdict.note ? [verdict.note] : [], warnings: verdict.warning ? [verdict.warning] : [] };
  return importChanges(path, readIf(root, path), wanted);
}

function claudeChanges(root, opts) {
  const wanted = opts.claude || isDir(root, '.claude') || Boolean(opts.env.CLAUDECODE);
  return importFileChanges(root, PATHS.claude, wanted);
}

function geminiMdChanges(root, opts) {
  if (!opts.geminiMd) return NO_CHANGES;
  const changes = importFileChanges(root, GEMINI_MD, true);
  const warning = 'GEMINI.md imports AGENTS.md; Google Antigravity reads both GEMINI.md and AGENTS.md, so the ProMa block may load twice there.';
  return { ...changes, warnings: [...changes.warnings, warning] };
}

/** Gemini settings change set plus the install-record entry it implies (or null). */
function geminiSettingsChanges(root, opts) {
  if (!opts.gemini && !isDir(root, '.gemini')) return { changes: NO_CHANGES, record: null };
  const before = readIf(root, SETTINGS_PATH);
  const merge = mergeGemini(before);
  if (merge.status === 'invalid') return { changes: { ...NO_CHANGES, warnings: [merge.message] }, record: null };
  if (merge.status === 'noop') return { changes: NO_CHANGES, record: null };
  const files = [writeEntry(SETTINGS_PATH, merge.content, before)];
  return { changes: { ...NO_CHANGES, files }, record: recordFromMerge(before, merge) };
}

/** Keep the ignore line for proma/.backup/ in .gitignore (created when absent); idempotent. */
function gitignoreChanges(root) {
  const file = readIf(root, GITIGNORE_PATH);
  if (file && ignoresBackups(file.text)) return NO_CHANGES;
  const text = appendLine(file ? file.text : '', GITIGNORE_LINE);
  const content = serializeText({ ...(file ?? { eol: '\n', bom: false }), text });
  return { ...NO_CHANGES, files: [{ path: GITIGNORE_PATH, content }], added: ['gitignore'] };
}

/** The install record after this run: earlier entries kept, `added` tokens and the Gemini entry folded in. */
function recordChanges(root, geminiRecord, added) {
  const prior = readIf(root, INSTALL_RECORD_PATH);
  const before = parseInstallRecord(prior ? prior.text : null);
  const next = mergeRecord(before, added, geminiRecord);
  if (JSON.stringify(next) === JSON.stringify(before) && prior) return NO_CHANGES;
  if (Object.keys(next).length === 0) return NO_CHANGES;
  return { ...NO_CHANGES, files: [{ path: INSTALL_RECORD_PATH, content: serializeInstallRecord(next) }] };
}

function hookChanges(root, opts) {
  if (!opts.preCommit) return { changes: NO_CHANGES, executable: [] };
  const snippet = `Add this line to ${HOOK_PATH}: ${HOOK_SNIPPET}`;
  if (!isDir(root, '.git')) return { changes: { ...NO_CHANGES, notes: [`Not a plain git checkout (no .git directory), so no hook was installed. ${snippet}`] }, executable: [] };
  const existing = readIf(root, HOOK_PATH);
  if (!existing) return { changes: { ...NO_CHANGES, files: [{ path: HOOK_PATH, content: HOOK_CONTENT }] }, executable: [HOOK_PATH] };
  if (serializeText(existing) === HOOK_CONTENT) return { changes: NO_CHANGES, executable: [] };
  return { changes: { ...NO_CHANGES, notes: [`${HOOK_PATH} already exists and was left alone. ${snippet}`] }, executable: [] };
}

/**
 * Plan `proma init`. `opts`: { name, desc, agent, claude, gemini, geminiMd,
 * preCommit, force, env }. Returns { error } (message, exit hint) or
 * { files, warnings, notes, executable } where `files` feeds `writeAll`.
 */
export function planInit(root, opts) {
  if (!opts.force && existsSync(toDisk(root, PATHS.state))) {
    return { error: `${PATHS.state} already exists, so this project is already set up. Run \`proma upgrade\` to refresh it, or \`proma migrate\` if it is a v1 project (or pass --force to re-scaffold with .bak copies).` };
  }
  if (opts.force) assertWritable(loadProject(root));
  const vars = { PROJECT_NAME: opts.name, PROJECT_DESC: opts.desc, DATE: opts.date, AGENT: opts.agent };
  const scaffold = [...scaffoldFiles(vars), { ...vendoredProtocol(), backup: true }];
  const gemini = geminiSettingsChanges(root, opts);
  const hook = hookChanges(root, opts);
  const merged = mergeChanges(
    { ...NO_CHANGES, files: scaffold },
    agentsChanges(readIf(root, PATHS.agents)),
    claudeChanges(root, opts),
    geminiMdChanges(root, opts),
    gemini.changes,
    gitattributesChanges(root),
    gitignoreChanges(root),
    hook.changes,
  );
  const record = recordChanges(root, gemini.record, merged.added);
  return { ...merged, files: [...merged.files, ...record.files], executable: hook.executable, removeDirs: [] };
}

/** Resolve the init options from parsed CLI values and the environment. */
export function initOptions(root, { positionals, values }, env) {
  const name = oneLine(positionals[0] ?? basename(root));
  const desc = oneLine(positionals.slice(1).join(' '));
  if (name === '') throw new PromaError('E_ARGS', 'the project name is empty');
  return {
    name,
    desc: desc === '' ? 'to be defined (see IN-001)' : desc,
    agent: resolveAgent(values.agent, env),
    date: today(env),
    claude: Boolean(values.claude),
    gemini: Boolean(values.gemini),
    geminiMd: Boolean(values['gemini-md']),
    preCommit: Boolean(values['pre-commit']),
    force: Boolean(values.force),
    env,
  };
}

/** Write a plan with one `writeAll` call (`forceEol` allows rewriting mixed-EOL files), then apply modes and prune empty directories. */
export function applyPlan(root, plan, { forceEol = false } = {}) {
  const result = writeAll(root, plan.files, { forceEol });
  for (const rel of plan.executable ?? []) {
    try { chmodSync(resolveInside(root, rel), 0o755); } catch { /* no POSIX modes (Windows) */ }
  }
  for (const rel of plan.removeDirs ?? []) {
    try {
      if (!linkInfo(root, rel).link) rmdirSync(resolveInside(root, rel));
    } catch { /* not empty or already gone */ }
  }
  return result;
}

/** Print the touched files, then notes (stdout) and warnings (stderr). */
export function report(io, command, plan, result) {
  const created = new Set(result.created);
  const lines = [
    ...result.written.map((p) => `  ${created.has(p) ? 'created ' : 'modified'} ${p}`),
    ...result.removed.map((p) => `  removed  ${p}`),
  ];
  io.stdout(lines.length > 0 ? `proma ${command}:\n${lines.join('\n')}\n` : `proma ${command}: nothing to change\n`);
  if (result.backupDir) {
    io.stdout(`backup: ${result.backedUp.length} original file(s) saved in ${result.backupDir}/ (git-ignored; delete when no longer needed)\n`);
  }
  for (const note of plan.notes) io.stdout(`${note}\n`);
  for (const warning of plan.warnings) io.stderr(`proma ${command}: warning: ${warning}\n`);
}

/**
 * Parse CLI arguments with node:util parseArgs. Returns { parsed } or
 * { exit } (usage errors print to stderr and exit 2, --help prints and exits 0).
 */
export function parseCli(command, usage, options, args, io) {
  let parsed;
  try {
    parsed = parseArgs({ args, options: { ...options, help: { type: 'boolean', short: 'h' } }, allowPositionals: true });
  } catch (err) {
    io.stderr(`proma ${command}: ${err.message}\n${usage}\n`);
    return { exit: 2 };
  }
  if (parsed.values.help) {
    io.stdout(`${usage}\n`);
    return { exit: 0 };
  }
  return { parsed };
}

/** Run `build()` (returns a plan), apply and report it; map errors to exit codes. */
export async function execute(io, command, build, { forceEol = false } = {}) {
  try {
    const plan = build();
    if (plan.error) {
      io.stderr(`proma ${command}: ${plan.error}\n`);
      return plan.exitCode ?? 1;
    }
    report(io, command, plan, applyPlan(io.cwd, plan, { forceEol }));
    return 0;
  } catch (err) {
    if (!(err instanceof PromaError)) throw err;
    io.stderr(`proma ${command}: ${err.message}\n`);
    return err.code === 'E_ARGS' ? 2 : 1;
  }
}
