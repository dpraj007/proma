// Reading and writing text files without changing their line endings or BOM
// (PROTOCOL §2). Everything inside the library works on LF-normalized text;
// `serializeText` puts the original EOL and BOM back.
import { readFileSync } from 'node:fs';
import { PromaError } from './errors.mjs';

const BOM = '﻿';

/** Replace every CRLF with LF. */
export function normalizeEol(text) {
  return text.replace(/\r\n/g, '\n');
}

/**
 * Decode a string or Buffer.
 * Returns { text, eol, bom, mixed }: `text` is LF-normalized with the BOM
 * removed; `eol` is the dominant line ending ('\r\n' wins ties); `mixed` is
 * true when both kinds occurred (the minority style is lost on write).
 */
export function decodeText(input) {
  let raw = Buffer.isBuffer(input) ? input.toString('utf8') : String(input);
  const bom = raw.startsWith(BOM);
  if (bom) raw = raw.slice(1);
  const crlf = (raw.match(/\r\n/g) || []).length;
  const lf = (raw.match(/\n/g) || []).length - crlf;
  const eol = crlf > 0 && crlf >= lf ? '\r\n' : '\n';
  return { text: normalizeEol(raw), eol, bom, mixed: crlf > 0 && lf > 0 };
}

// Code point ranges that must never reach a terminal: C0/C1 controls (ESC starts escape
// sequences), zero-width characters, line/paragraph separators and bidi overrides.
const UNSAFE_RANGES = [[0x00, 0x1f], [0x7f, 0x9f], [0x200b, 0x200f], [0x2028, 0x202e], [0x2066, 0x2069], [0xfeff, 0xfeff]];
const UNSAFE_RE = new RegExp(`[${UNSAFE_RANGES.map(([lo, hi]) => String.fromCodePoint(lo) + '-' + String.fromCodePoint(hi)).join('')}]`, 'g');

/**
 * Make untrusted text safe to print on one terminal line: control, zero-width and
 * bidi characters become spaces, whitespace runs collapse, and the result is cut to
 * `max` characters (ending in an ellipsis when it was cut).
 */
export function cleanLine(value, max = Infinity) {
  const chars = [...String(value).replace(UNSAFE_RE, ' ').replace(/\s+/g, ' ').trim()];
  return chars.length > max ? `${chars.slice(0, max - 1).join('').trimEnd()}…` : chars.join('');
}

/** Wrap in-memory text as a new file: LF, no BOM. */
export function newText(text) {
  return { text: normalizeEol(text), eol: '\n', bom: false, mixed: false };
}

/** Inverse of decodeText: restore the original EOL and BOM. */
export function serializeText({ text, eol = '\n', bom = false }) {
  const lf = normalizeEol(text);
  const body = eol === '\r\n' ? lf.replace(/\n/g, '\r\n') : lf;
  return bom ? BOM + body : body;
}

/**
 * Read and decode a file. Throws PromaError 'E_NOT_FOUND' when it does not
 * exist and 'E_READ' for any other failure (details.path is set).
 */
export function readText(path) {
  try {
    return decodeText(readFileSync(path));
  } catch (err) {
    const code = err && err.code === 'ENOENT' ? 'E_NOT_FOUND' : 'E_READ';
    throw new PromaError(code, `cannot read ${path}: ${err.message}`, { path });
  }
}

/** Like readText but returns null when the file does not exist. */
export function readTextIfExists(path) {
  try {
    return readText(path);
  } catch (err) {
    if (err instanceof PromaError && err.code === 'E_NOT_FOUND') return null;
    throw err;
  }
}
