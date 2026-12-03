// Shared test helpers (not a test file: the runner only picks up *.test.mjs).
import { readFileSync, mkdtempSync, cpSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

export const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const FIXTURES = join(REPO, 'test', 'fixtures');
export const PROTOCOL_PATH = join(REPO, 'spec', 'PROTOCOL.md');
export const FROZEN_TODAY = '2026-12-02';

export const fixture = (...parts) => join(FIXTURES, ...parts);

/** Read a file as LF-normalized text. */
export function readLf(path) {
  return readFileSync(path, 'utf8').replace(/^﻿/, '').replace(/\r\n/g, '\n');
}

/** Copy a fixture (or any dir) into a fresh temp dir; returns { dir, cleanup }. */
export function tempCopy(src) {
  const dir = mkdtempSync(join(tmpdir(), 'proma-test-'));
  cpSync(src, dir, { recursive: true });
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

/** Make an empty temp dir; returns { dir, cleanup }. */
export function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), 'proma-test-'));
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

/** Write files ({ 'a/b.md': 'text' }) under a dir. */
export function writeTree(dir, files) {
  for (const [rel, content] of Object.entries(files)) {
    const full = join(dir, ...rel.split('/'));
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
}

/** Parse the first markdown table found at/after `anchor` (a string or RegExp). */
export function mdTable(markdown, anchor) {
  const lines = markdown.split('\n');
  const match = (l) => (typeof anchor === 'function' ? anchor(l) : anchor instanceof RegExp ? anchor.test(l) : l.includes(anchor));
  const start = lines.findIndex(match);
  if (start < 0) throw new Error(`anchor not found: ${anchor}`);
  let i = start;
  while (i < lines.length && !lines[i].startsWith('|')) i += 1;
  const rows = [];
  for (; i < lines.length && lines[i].startsWith('|'); i += 1) {
    const cells = lines[i].replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
    if (cells.every((c) => /^-+$/.test(c))) continue;
    rows.push(cells);
  }
  return rows.slice(1); // drop the header row
}

/** Values of a "`a`, `b`" cell. */
export const ticks = (cell) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
