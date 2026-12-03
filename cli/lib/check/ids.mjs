// ID rules: bad-id, provisional-id, duplicate-id, duplicate-id-archive (§7, §17).
import { parseId } from '../spec.mjs';
import { finding } from './finding.mjs';

/** bad-id: a core-prefix ID that matches no pattern, or a heading that is not an ID at all. */
export function badIds({ entries }) {
  return entries.filter((e) => e.type !== 'ext').flatMap((e) => {
    const kind = parseId(e.id).kind;
    if (kind === 'bad') return [finding('bad-id', e.file, e.record.line, `${e.id} matches no final or provisional ID pattern`)];
    if (kind === 'unknown') return [finding('bad-id', e.file, e.record.line, `${e.id} is not an ID`)];
    return [];
  });
}

/** provisional-id: provisional IDs are only legal off the default branch (§7, §17). */
export function provisionalIds({ entries, onDefault }) {
  if (!onDefault) return [];
  return entries
    .filter((e) => parseId(e.id).kind === 'provisional')
    .map((e) => finding('provisional-id', e.file, e.record.line, e.id));
}

function duplicatesOf(id, hits) {
  const live = hits.filter((h) => h.live);
  const archived = hits.filter((h) => !h.live);
  const where = (h) => `${h.file}:${h.record.line}`;
  return [
    ...live.slice(1).map((h) => finding('duplicate-id', h.file, h.record.line, `${id} is already used at ${where(live[0])}`)),
    ...(live.length > 0 && archived.length > 0
      ? [finding('duplicate-id-archive', live[0].file, live[0].record.line, `${id} is also in ${where(archived[0])}`)] : []),
    ...archived.slice(1).map((h) => finding('duplicate-id-archive', h.file, h.record.line, `${id} is already used at ${where(archived[0])}`)),
  ];
}

/** duplicate-id and duplicate-id-archive: IDs are unique across live files and archive. */
export function duplicateIds({ index }) {
  return [...index].filter(([, hits]) => hits.length > 1).flatMap(([id, hits]) => duplicatesOf(id, hits));
}
