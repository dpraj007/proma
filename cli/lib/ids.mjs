// ID minting (PROTOCOL §7): final IDs (max + 1 across live files, archive and
// decisions filenames) and provisional IDs for unattended agents (§17).
import { basename } from 'node:path';
import { allRecords } from './project.mjs';
import { PromaError } from './errors.mjs';
import {
  CORE_PREFIXES, ID_PATTERNS, PROVISIONAL_SLUG_MAX, formatId, parseAdrFilename, parseId,
} from './spec.mjs';

const SLUG_RE = /^[a-z][a-z0-9]{0,11}$/;
const FALLBACK_SLUG = 'bot';
const maxOf = (numbers) => numbers.reduce((a, b) => Math.max(a, b), 0);

/** Every ID the project uses: record headings (live and archive) plus ADR filenames. */
function usedIds(model) {
  const fromFiles = model.adrs.map((a) => parseAdrFilename(basename(a.file))?.id).filter(Boolean);
  return [...allRecords(model).map((e) => e.id), ...fromFiles];
}

function assertCore(prefix) {
  if (!CORE_PREFIXES.includes(prefix)) {
    throw new PromaError('E_ARGS', `unknown ID prefix "${prefix}" (expected ${CORE_PREFIXES.join(', ')})`, { prefix });
  }
}

/** True for a provisional ID such as `TASK-bot-1` (§7). */
export function isProvisional(id) {
  return parseId(id).kind === 'provisional';
}

/** Mint the next final ID of `prefix`: maximum final number + 1, padded (§7). Provisional IDs are ignored. */
export function nextId(model, prefix) {
  assertCore(prefix);
  const numbers = usedIds(model)
    .map(parseId)
    .filter((p) => p.kind === 'final' && p.prefix === prefix)
    .map((p) => p.number);
  return formatId(prefix, maxOf(numbers) + 1);
}

/** Provisional slug of a branch name (§7): `[a-z][a-z0-9]{0,11}`, `bot` when nothing is left. */
export function provisionalSlug(branchName) {
  const last = String(branchName ?? '').split('/').pop().toLowerCase().replace(/[^a-z0-9]/g, '');
  if (last === '') return FALLBACK_SLUG;
  const slug = /^[0-9]/.test(last) ? `x${last}` : last;
  return slug.slice(0, PROVISIONAL_SLUG_MAX);
}

/** Next provisional ID `PREFIX-slug-n`: n is 1 + the highest n used with that prefix and slug (§7). */
export function nextProvisionalId(model, prefix, slug) {
  assertCore(prefix);
  if (!ID_PATTERNS[prefix].provisional) {
    throw new PromaError('E_ARGS', `${prefix} has no provisional IDs`, { prefix });
  }
  if (!SLUG_RE.test(slug)) throw new PromaError('E_ARGS', `bad provisional slug "${slug}"`, { slug });
  const used = usedIds(model)
    .map(parseId)
    .filter((p) => p.kind === 'provisional' && p.prefix === prefix && p.slug === slug)
    .map((p) => p.n);
  return `${prefix}-${slug}-${maxOf(used) + 1}`;
}
