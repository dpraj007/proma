// proma/.install.json: what `init` ADDED to files the user may also own, so that
// `uninstall` undoes exactly that and nothing else. Shape (every key optional):
//   { gemini: {...},                 // .gemini/settings.json merge (gemini-settings.mjs)
//     imports: ['CLAUDE.md', ...],   // files where init added the `@AGENTS.md` line
//     gitattributes: true,           // init added the `proma/LOG.md merge=union` line
//     gitignore: true }              // init added the `proma/.backup/` line
import { normalizeEol } from './text.mjs';

export const INSTALL_RECORD_PATH = 'proma/.install.json';

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Parse the record; anything unusable yields {}. */
export function parseInstallRecord(text) {
  if (typeof text !== 'string') return {};
  try {
    const value = JSON.parse(normalizeEol(text));
    return isObject(value) ? value : {};
  } catch {
    return {};
  }
}

/** Serialize a record (stable, LF, trailing newline). */
export function serializeInstallRecord(record) {
  return `${JSON.stringify(record, null, 2)}\n`;
}

/**
 * Fold what a run added into the prior record without ever dropping an earlier
 * entry: `added` is a list of tokens ('import:CLAUDE.md', 'gitattributes',
 * 'gitignore'); `gemini` replaces the gemini entry when given.
 */
export function mergeRecord(prior, added = [], gemini = null) {
  const imports = [...new Set([...(Array.isArray(prior.imports) ? prior.imports : []),
    ...added.filter((a) => a.startsWith('import:')).map((a) => a.slice('import:'.length))])];
  return {
    ...prior,
    ...(gemini ? { gemini } : {}),
    ...(imports.length > 0 ? { imports } : {}),
    ...(prior.gitattributes === true || added.includes('gitattributes') ? { gitattributes: true } : {}),
    ...(prior.gitignore === true || added.includes('gitignore') ? { gitignore: true } : {}),
  };
}

/** True when the record says `init` added `token` ('import:CLAUDE.md', 'gitattributes', 'gitignore'). */
export function wasAdded(record, token) {
  if (token.startsWith('import:')) return Array.isArray(record.imports) && record.imports.includes(token.slice('import:'.length));
  return record[token] === true;
}
