// Shared, read-only context handed to every rule group.
import { basename } from 'node:path';
import { allRecords, idIndex } from '../project.mjs';
import { TYPES, TYPE_INFO } from '../spec.mjs';


/** The field entry (`{ key, value, line }`) for `key`, first occurrence. */
export const fieldOf = (record, key) => record.fields.find((f) => f.key === key);

/** Line of the field `key`, or of the record heading when the field is absent. */
export const fieldLine = (record, key) => fieldOf(record, key)?.line ?? record.line;

/** Split a comma list into trimmed items. */
export const splitList = (value) => value.split(',').map((s) => s.trim());

/** File name of a root-relative POSIX path. */
export const baseName = (path) => basename(path);

/** True if `entry` is a record whose file role gives it a §4 schema. */
export function hasSchema(entry) {
  if (!TYPES.includes(entry.type)) return false;
  return entry.live ? entry.prefix === TYPE_INFO[entry.type].prefix : true;
}

/** Build the context for one run. `opts` is { strict, prev, onDefaultBranch }. */
export function buildContext(model, opts = {}) {
  const entries = allRecords(model);
  const index = idIndex(model);
  const resolve = (id) => {
    const hits = index.get(id);
    return hits ? (hits.find((h) => h.live) ?? hits[0]) : undefined;
  };
  return Object.freeze({
    model,
    opts,
    entries,
    schemaEntries: entries.filter(hasSchema),
    index,
    resolve,
    registered: new Set(model.extensions.entries.map((e) => e.prefix)),
    onDefault: opts.onDefaultBranch !== false,
    prev: opts.prev ?? null,
  });
}
