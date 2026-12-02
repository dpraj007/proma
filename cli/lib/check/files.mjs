// File-level rules: missing-file, bad-archive-name, adr-filename-mismatch.
import { PATHS, ARCHIVE_NAME_RE, parseAdrFilename } from '../spec.mjs';
import { finding } from './finding.mjs';
import { baseName } from './context.mjs';

/** missing-file (§2): a core file is absent or unreadable; views and optional files are not core. */
export function missingFiles({ model }) {
  const unreadable = new Map(model.unreadable.map((u) => [u.path, u.message]));
  return model.missing
    .filter((m) => m.role === 'core')
    .map((m) => finding(
      'missing-file', m.path, 0,
      unreadable.has(m.path) ? `cannot read ${baseName(m.path)}: ${unreadable.get(m.path)}` : `missing ${baseName(m.path)}`,
    ));
}

/**
 * missing-file for every file or directory the loader refused or could not read that
 * `missingFiles` does not already cover (ADRs, archive, extension files, views): too
 * large, not a regular file, or a directory with more than 500 files.
 */
export function unreadableFiles({ model }) {
  const core = new Set(model.missing.filter((m) => m.role === 'core').map((m) => m.path));
  return model.unreadable.filter((u) => !core.has(u.path))
    .map((u) => finding('missing-file', u.path, 0, `cannot read ${baseName(u.path)}: ${u.message}`));
}

/** Registered extension files that do not exist (§18). */
export function missingRegistered({ model }) {
  return model.extensions.entries
    .filter((e) => e.file && !e.file.endsWith('/') && !model.extensions.skipped.some((s) => s.prefix === e.prefix))
    .filter((e) => !model.files.has(`${PATHS.dir}/${e.file.replace(/^\.\//, '')}`))
    .map((e) => finding('missing-file', PATHS.extensions, e.line, `missing ${e.file} registered for ${e.prefix}`));
}

/** bad-archive-name (§9). */
export function archiveNames({ model }) {
  return model.archive
    .filter((a) => !ARCHIVE_NAME_RE.test(baseName(a.file)))
    .map((a) => finding('bad-archive-name', a.file, 0, `archive/${baseName(a.file)} is not named YYYY-MM.md`));
}

function adrFindings(adr) {
  const name = baseName(adr.file);
  const parsed = parseAdrFilename(name);
  const [first, second] = adr.doc.records;
  const line = first?.line ?? 1;
  const mismatch = !parsed
    ? [finding('adr-filename-mismatch', adr.file, line, `${name} does not start with an ADR id`)]
    : first && first.id !== parsed.id
      ? [finding('adr-filename-mismatch', adr.file, line, `${name}: filename id ${parsed.id} differs from heading id ${first.id}`)]
      : [];
  const count = !first && adr.doc.errors.length === 0
    ? [finding('malformed-record', adr.file, 1, 'ADR file holds no record')]
    : second
      ? [finding('malformed-record', adr.file, second.line, 'ADR file holds more than one record')]
      : [];
  return [...mismatch, ...count];
}

/** adr-filename-mismatch (§12), plus the one-record-per-file rule. */
export function adrFiles({ model }) {
  return model.adrs.flatMap(adrFindings);
}
