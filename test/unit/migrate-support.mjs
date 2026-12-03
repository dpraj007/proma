// Shared helpers for the migrate tests (not a test file: the runner only
// picks up *.test.mjs). Includes the lossless-property checker.
import { readdirSync, readFileSync, statSync, existsSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep, dirname } from 'node:path';
import { main } from '../../cli/proma.mjs';
import { statusOf, priorityOf, gateOf, flagOf, tokens } from '../../cli/lib/migrate/vocab.mjs';
import { V1_BLOCK_LINES, normaliseBlockLine } from '../../cli/lib/migrate/v1-block.mjs';
import { FROZEN_TODAY } from './_helpers.mjs';

/** Run `proma <args>` with a captured io; returns { code, out, err }. */
export async function proma(args, dir, env = {}) {
  let out = '';
  let err = '';
  const io = {
    cwd: dir,
    env: { PROMA_TODAY: FROZEN_TODAY, ...env },
    stdout: (s) => { out += s; },
    stderr: (s) => { err += s; },
  };
  const code = await main(args, io);
  return { code, out, err };
}

/** Every file under `dir` (root-relative POSIX paths), skipping backup directories. */
export function listFiles(dir, skip = (rel) => rel.split('/').some((p) => p.startsWith('.v1-backup-'))) {
  const out = [];
  const walk = (abs) => {
    for (const name of readdirSync(abs)) {
      const full = join(abs, name);
      const rel = relative(dir, full).split(sep).join('/');
      if (skip(rel)) continue;
      if (statSync(full).isDirectory()) walk(full);
      else out.push(rel);
    }
  };
  if (existsSync(dir)) walk(dir);
  return out.sort();
}

const lf = (text) => text.replace(/^﻿/, '').replace(/\r\n/g, '\n');
export const readFile = (dir, rel) => lf(readFileSync(join(dir, ...rel.split('/')), 'utf8'));

// --- the lossless property ------------------------------------------------------

const norm = (s) => String(s).replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
const DERIVED = new Set(['proma/TODO.md', 'proma/PROGRESS.md']);
const STRUCTURAL_HEADINGS = [
  /^(?:Active|Completed|Open|Resolved|Closed Epics|Deferred Epics|Local Extensions)$/,
  /^(?:Archived Tasks|Archived Inbox Items|Open Flags|Progress Log|Yellow|Red)$/,
  /^Archive\b/, /^Archive Index$/, /^Decision Log$/,
];
const PLACEHOLDER_LINES = [
  /^<!--\s*(?:human fills in here|fill in your answer here)\s*-->$/i,
  /^_\(.*\)_$/, /^_none_$/, /^-{3,}$/, /^\(none\)$/i, /^- \(none\)$/i,
];
const EMPTY_VALUE = /^(?:\(?\s*(?:none|empty|filled on completion|n\/a)\s*\)?|-|—|)$/i;
const ID_LIST = /^(?:[A-Z]{2,6}-\d+)(?:\s*[|,]\s*[A-Z]{2,6}-\d+)*$/;
const MAPPED_KEYS = new Set(['status', 'priority', 'type', 'gate_type', 'gate', 'flag', 'stale']);

/** True for a one-word value that the migrator maps through the v1 vocabulary. */
function vocabValue(key, value) {
  const t = tokens(value);
  if (t.length !== 1 || !MAPPED_KEYS.has(key)) return false;
  if (key === 'priority') return priorityOf(value) !== null;
  if (key === 'type' || key === 'gate_type' || key === 'gate') return gateOf(value).exact;
  if (key === 'flag') return flagOf(value) !== null;
  if (key === 'stale') return true;
  return ['task', 'epic', 'in', 'adr'].some((type) => statusOf(type, value) !== null);
}

function buildBlob(outDir) {
  const skip = (rel) => rel.split('/').some((p) => p.startsWith('.v1-backup-') || p === '.backup')
    || rel === 'proma/MIGRATION-REPORT.md' || DERIVED.has(rel) || rel.endsWith('.bak') || rel.endsWith('.proma-new');
  return norm(listFiles(outDir, skip).filter((r) => r.endsWith('.md')).map((r) => readFile(outDir, r)).join('\n'));
}

/** One checkable item of a v1 file. */
const item = (rel, kind, text, extra = {}) => ({ rel, kind, text, ...extra });

const FIELD = /^\s*[-*] \*\*([^*]+?)\*\*[ \t]*(.*)$/;

function fieldItem(rel, line) {
  const m = FIELD.exec(line);
  if (!m) return null;
  const inside = m[1].trim().endsWith(':');
  if (!inside && !m[2].startsWith(':')) return null;
  const key = m[1].trim().replace(/:$/, '').toLowerCase().replace(/[\s-]+/g, '_');
  return item(rel, 'field', m[2].replace(/^:/, '').trim(), { key });
}

/** Items of one v1 file: field values, table cells and body lines. */
export function itemsOf(rel, text) {
  const out = [];
  let header = true;
  let inBlock = false;
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd();
    if (rel.endsWith('CLAUDE.md') || rel.endsWith('AGENTS.md')) {
      if (/<!-- PROMA:START/.test(line)) inBlock = true;
      const stock = inBlock && V1_BLOCK_LINES.has(normaliseBlockLine(line));
      if (/<!-- PROMA:END/.test(line)) inBlock = false;
      if (stock) continue;
    }
    if (line.trim() === '') { header = true; continue; }
    if (line.trim().startsWith('|')) {
      const cells = line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      if (header) { header = false; out.push(item(rel, 'header', cells.join('|'))); continue; }
      if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
      cells.filter(Boolean).forEach((c, i) => out.push(item(rel, 'cell', c, { col: i })));
      continue;
    }
    const f = fieldItem(rel, line);
    out.push(f ?? item(rel, 'line', line.replace(/^\s*(?:[-*+]|\d+\.)\s+/, '').replace(/^>\s*/, '')));
  }
  return out;
}

const isHeading = (t) => /^#{1,6}\s/.test(t);

function accepted(it, blob) {
  const has = (t) => blob.includes(norm(t));
  const text = norm(it.text);
  if (it.kind === 'header') return true;
  if (it.kind === 'field') {
    if (EMPTY_VALUE.test(text) || vocabValue(it.key, text)) return true;
    if (has(text)) return true;
    return ID_LIST.test(text) && text.split(/\s*[|,]\s*/).every(has);
  }
  if (it.kind === 'cell') return has(text) || gateOf(text).exact || (ID_LIST.test(text) && text.split(/s*[|,]s*/).every(has));
  const body = text.replace(/^#{1,6}\s+/, '').replace(/^[🔴🟡]\s*/u, '').replace(/^Answer:\s*/, '');
  if (isHeading(text) && STRUCTURAL_HEADINGS.some((re) => re.test(body))) return true;
  if (PLACEHOLDER_LINES.some((re) => re.test(text)) || has(body)) return true;
  const dated = /^(\d{4}-\d{2}-\d{2})\s*[:\-—–]\s*(.+)$/.exec(body);
  return Boolean(dated) && has(dated[1]) && has(dated[2]);
}

/**
 * The lossless property: every field value, table cell and body line of the
 * v1 project in `v1Dir` appears (whitespace-normalised) in a text file of the
 * migrated project in `outDir`, unless it is a placeholder, a dropped status
 * heading, a derived view, or a recognised v1 vocabulary word. Returns the
 * missing items as strings (empty = lossless).
 */
export function missingItems(v1Dir, outDir) {
  const blob = buildBlob(outDir);
  const files = listFiles(v1Dir).filter((r) => r.endsWith('.md') && !DERIVED.has(r) && r !== 'proma/MIGRATION-REPORT.md' && !r.endsWith('.bak') && !r.startsWith('proma/.backup/'));
  return files.flatMap((rel) => itemsOf(rel, readFile(v1Dir, rel))
    .filter((it) => !accepted(it, blob))
    .map((it) => `${rel} [${it.kind}${it.key ? ` ${it.key}` : ''}]: ${it.text}`));
}

// --- synthetic v1 projects ------------------------------------------------------

/** A small, valid v1 project (files by root-relative path); override or add files per test. */
export const V1_BASE = Object.freeze({
  'proma/STATE.md': '# STATE — Demo\n\n- **current_epic:** EPIC-01\n- **current_task:** (none)\n- **last_tick:** 2026-12-01\n- **tick_count:** 3\n',
  'proma/ROADMAP.md': '# ROADMAP — Demo\n\n### EPIC-01 — Core\n- **status:** active\n- **created:** 2026-11-01\n- **exit_criteria:**\n  - [ ] first\n  - [x] second\n',
  'proma/BACKLOG.md': '# BACKLOG\n\n## Active\n\n### TASK-001 — First\n- **priority:** high\n- **status:** open\n- **epic:** EPIC-01\n- **blocked_by:** (none)\n- **created:** 2026-11-02\n- **summary:** do it\n',
  'proma/INBOX.md': '# INBOX\n\n## Open\n',
});

/** Write a v1 project (base plus overrides; a null value removes a base file) to a temp dir. */
export function makeV1(overrides = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'proma-v1-'));
  const files = { ...V1_BASE, ...overrides };
  for (const [rel, text] of Object.entries(files)) {
    if (text === null) continue;
    const full = join(dir, ...rel.split('/'));
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, text);
  }
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

/** Path of the newest proma/.backup/<stamp>/<rel> copy of `rel` under `dir`, or null. */
export function backupOf(dir, rel) {
  const root = join(dir, 'proma', '.backup');
  if (!existsSync(root)) return null;
  const hits = readdirSync(root).sort().reverse().map((stamp) => join(root, stamp, rel)).filter((p) => existsSync(p));
  return hits[0] ?? null;
}
