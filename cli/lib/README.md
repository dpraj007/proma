# cli/lib API reference (foundation layer)

Zero-dependency ESM (`.mjs`, Node >= 18). Everything here is synchronous and pure unless stated. This file is the contract for the `check`, `tick`/`ids`/`hook` and `init`/`inject` modules; read it instead of the sources. Section numbers (`§N`) refer to `spec/PROTOCOL.md`.

## Conventions

- **Text is LF.** `readText` returns LF-normalized text with the BOM removed. All parsers and editors take and return LF text. Restore the original EOL/BOM only at write time with `serializeText`.
- **Line numbers are 1-based** and refer to the LF text, which are the file's line numbers (a BOM is not a line; CRLF counts as one line break).
- **Immutable.** Parsed documents and the project model are deeply frozen (the `files` Map is the one exception, treat it as read-only). Edit helpers return **new** objects and never mutate their input.
- **Parsers never throw on bad project content.** They collect problems in `errors` arrays as `{ rule, line, message }` where `rule` is a stable §22 rule name (`malformed-record`, `duplicate-key`, `malformed-frontmatter`, `bad-handoff`). Validation of values (enums, dates, references, ...) is NOT done by the parsers; that is `check`.
- **Error model.** Bad *content* never throws. Programmer or environment faults throw `PromaError` (`errors.mjs`): `err.code` is a stable string, `err.details` a frozen object. Codes: `E_NOT_FOUND`, `E_READ` (text), `E_FRONTMATTER`, `E_FRONTMATTER_KEY`, `E_FRONTMATTER_VALUE` (frontmatter), `E_NO_RECORD`, `E_DUPLICATE_ID`, `E_FIELD_KEY`, `E_FIELD_VALUE`, `E_BAD_RECORD` (records), `E_PATH`, `E_ARGS`, `E_WRITE`, `E_MIXED_EOL` (fsx), `E_ROOT` (project), `E_SKEW` (guard), `E_UNREADABLE`, `E_STATE` (tick). `git.mjs` never throws at all.
- **Paths** inside the model are root-relative POSIX strings (`proma/STATE.md`) even on Windows. Use `node:path` `join(root, ...rel.split('/'))` for disk access.
- **Tests:** `node scripts/run-tests.mjs` (or `node --test "test/unit/**/*.test.mjs"` on Node >= 21); coverage with `--coverage` / `--experimental-test-coverage`. Test helpers live in `test/unit/_helpers.mjs` (`fixture()`, `tempCopy()`, `tempDir()`, `writeTree()`, `readLf()`). Frozen "today" for fixtures: `PROMA_TODAY=2026-12-02`.

### The read, edit, write recipe

```js
import { loadProject } from './project.mjs';
import { setField, serialize } from './records.mjs';
import { serializeText } from './text.mjs';
import { writeAll } from './fsx.mjs';

const model = loadProject(root);
const doc = setField(model.backlog, 'TASK-006', 'flag', 'yellow');          // new doc
const file = model.files.get('proma/BACKLOG.md');                          // { text, eol, bom, ... }
writeAll(root, [{ path: 'proma/BACKLOG.md', content: serializeText({ ...file, text: serialize(doc) }) }]);
```

Compute **all** new file contents first, then call `writeAll` once (atomic-ish write set, §Write safety).

---

## spec.mjs: constants and ID helpers

The single code source for PROTOCOL.md. `test/unit/spec-drift.test.mjs` parses the spec tables and fails if this file drifts, so never hard-code a literal that exists here. All exported objects/arrays are deeply frozen.

| Export | Meaning |
|---|---|
| `PROTOCOL_VERSION` `'2.0'`, `PROTOCOL_MAJOR` `2`, `PROTOCOL_MINOR` `0` | §21 |
| `PATHS` | `{ agents, claude, geminiMd, gitattributes, dir, protocol, state, roadmap, backlog, inbox, log, extensions, decisions, archive, todo, progress }`, root-relative POSIX paths (`decisions`/`archive` are directories) |
| `ARCHIVE_NAME_RE`, `GITATTRIBUTES_LINE` | `YYYY-MM.md` (month 01-12); `'proma/LOG.md merge=union'` |
| `ENUMS` | `{ taskStatus, priority, epicStatus, inboxStatus, inboxGate, adrStatus, flag, handoffState }`: arrays of lowercase strings (§6) |
| `ENUM_TITLES` | labels of the §6 table to `ENUMS` keys |
| `TYPES` `['epic','task','in','adr']`, `TYPE_INFO` | `TYPE_INFO[type] = { prefix, file, statusEnum }` (`file` is null for adr) |
| `CORE_PREFIXES`, `PREFIX_TO_TYPE` | `['EPIC','TASK','IN','ADR']`; `{ EPIC:'epic', TASK:'task', IN:'in', ADR:'adr' }` |
| `TRANSITIONS`, `isTerminal` | `TRANSITIONS[type][from] = [to, ...]` (§6); `isTerminal(type, status)` |
| `ID_PATTERNS` | `ID_PATTERNS[PREFIX] = { final: RegExp, provisional: RegExp\|null }` (§7) |
| `CUSTOM_PREFIX_RE`, `PROVISIONAL_SLUG_MAX` | `^[A-Z]{2,6}$`; `12` |
| `HEADING_RE`, `FIELD_LINE_RE`, `FIELD_KEY_RE`, `PART_HEADING_RE` | §3 grammar. `HEADING_RE = /^### (\S+) — (\S.*)$/` (em dash U+2014). `FIELD_LINE_RE` captures `[key, value]`. `PART_HEADING_RE = /^#### (\S[^\n]*)$/` is linear on purpose: it captures the rest of the line, so callers `.trim()` the name (a lazy group before `\s*$` is quadratic) |
| `DATE_RE`, `AGENT_ID_RE`, `AGENT_UNKNOWN` | shape only (use `isValidDate` for the calendar); §15 regex; `'unknown'` |
| `ANSWER_PLACEHOLDER` | `'<!-- answer below this line -->'` |
| `BLOCK` `{ start: '<!-- PROMA:START v2 -->', end: '<!-- PROMA:END -->' }`, `BLOCK_START_RE` | `BLOCK_START_RE` also matches the v1 sentinel; group 1 is the version (`'2'`) or undefined for v1 |
| `VIEW_HEADER` | the derived-view comment line (§13) |
| `LOG_LINE_RE`, `LOG_EVENTS`, `FLAG_LINE_RE`, `FLAGS_NONE_LINE` | §14 grammar and event list; `- (yellow\|red): ID — reason`; `'- none'` |
| `THRESHOLDS` | `{ inboxYellowDays:3, inboxRedDays:7, staleTaskDays:7, archiveAfterDays:7, recentLogLines:10 }` |
| `BUDGETS` | `{ stateBytes: 8192, agentsBlockStartBytes: 20480, blockLines: 20, blockBytes: 1536, skillLines: 150 }` |
| `FIELDS` | per-type field tables (§4): `FIELDS[type][key] = { req: 'R'\|'C'\|'O', kind, enum?, prefix?, whenStatus?, iff? }`; types `task epic in adr extension`. `kind` is `enum` (`enum` names an `ENUMS` key), `date`, `id` (`prefix` = required ID prefix), `blocked_by`, `idlist`, `text`. For `C` fields `whenStatus` lists the statuses that require it and `iff: true` means it must be absent otherwise (`closed-mismatch`) |
| `BODY_PARTS` | `BODY_PARTS[type] = { required: [...], optional: [...] }` of `####` part names |
| `STATE_KEYS` | ordered `[{ key, kind, prefix?, neutral }]`; `neutral` is the self-heal value for a missing key; `STATE_KEY_NAMES` is the key list |
| `HANDOFF_FIELDS`, `HANDOFF_FIELD_NAMES` | `[{ key, kind, enum?, prefix? }]` |
| `RULES`, `RULE_NAMES` | the 41 §22 rules, in table order: `{ name, severities: ['error'\|'warning', ...], section, strict }`. `strict` is the severity under `--strict` (only `provisional-id`: `'error'`), else null. Rules with two severities (`blocked-mismatch`, `protocol-skew`) list both; the variant is chosen by the checker |

### Functions

**`parseVersion(text) -> { major, minor } | null`** and **`versionSkew(a, b) -> 'none'|'minor'|'major'|'invalid'`**
```js
parseVersion('2.1');            // { major: 2, minor: 1 }
versionSkew('3.0', '2.0');      // 'major'
versionSkew('2.0', 'x');        // 'invalid'
```

**`isTerminal(type, status) -> boolean`**, **`isLegalTransition(type, from, to) -> boolean`** (an unchanged status is legal; unknown statuses are illegal; `type` is `task|epic|in|adr`)
```js
isTerminal('task', 'cancelled');                 // true
isLegalTransition('task', 'done', 'open');       // false
isLegalTransition('in', 'open', 'answered');     // true
```

**`parseId(id) -> { id, kind, prefix, type, number?, slug?, n? }`**. `kind` is `'final'` (has `number`), `'provisional'` (has `slug`, `n`), `'bad'` (core prefix but no pattern matches, e.g. `TASK-9`, `EPIC-x-1`), `'custom'` (ID-shaped, non-core prefix, `type: null`) or `'unknown'` (not ID-shaped, `prefix: null`).
```js
parseId('TASK-014');         // { kind:'final', prefix:'TASK', type:'task', number:14, ... }
parseId('IN-bot-2');         // { kind:'provisional', slug:'bot', n:2, ... }
parseId('OBS-001').kind;     // 'custom'
```

**`formatId(prefix, number) -> string`** pads to the minimum width: `formatId('TASK', 9) // 'TASK-009'`, `formatId('EPIC', 4) // 'EPIC-04'`, `formatId('TASK', 1234) // 'TASK-1234'`.

**`compareIds(a, b) -> number`**: total order (prefix alphabetical, final before provisional, final numerically, provisional by slug then n). Use as `ids.sort(compareIds)`; `TASK-1000` sorts after `TASK-009`.

**`parseLogLine(line) -> { date, agent, subject, event, text } | null`** and **`formatLogLine({ date, agent, subject = '-', event, text }) -> string`**
```js
parseLogLine('- 2026-12-02 [a/b] TASK-014 closed — done');   // { subject:'TASK-014', event:'closed', ... }
formatLogLine({ date:'2026-12-02', agent:'a/b', event:'tick', text:'x' }); // '- 2026-12-02 [a/b] - tick — x'
parseLogLine('- 2026-12-02 codex finished');                  // null
```

**`ruleInfo(name) -> rule | undefined`**: `ruleInfo('provisional-id').strict // 'error'`.

**`slugify(title) -> string`** (lowercase, hyphenated, <= 50 chars, no trailing hyphen), **`parseAdrFilename(name) -> { id, slug } | null`**, **`adrFilename(id, title) -> string`**
```js
slugify('Use the Stock Map!');                    // 'use-the-stock-map'
parseAdrFilename('ADR-001-use-x.md');             // { id:'ADR-001', slug:'use-x' }   (also ADR-<slug>-<n>-<title>.md)
adrFilename('ADR-003', 'Use X');                  // 'ADR-003-use-x.md'
```

---

## errors.mjs

**`class PromaError extends Error`** `new PromaError(code, message, details = {})`: fields `name = 'PromaError'`, `code`, `details` (frozen).
```js
try { setField(doc, 'TASK-999', 'a', 'b'); } catch (e) { if (e instanceof PromaError) console.error(e.code); } // 'E_NO_RECORD'
```

## clock.mjs

All dates are `YYYY-MM-DD` strings; arithmetic is UTC calendar math (no DST or time-zone drift).

- **`today(env = process.env) -> string`**: the local date; a valid `env.PROMA_TODAY` overrides it (an invalid override is ignored).
- **`isValidDate(value) -> boolean`**: real calendar date (`2026-11-31` is false).
- **`daysBetween(from, to) -> number`**: whole days, positive when `to` is later; `NaN` if either is invalid.
- **`addDays(date, days) -> string | null`**: `null` for an invalid date.
- **`monthOf(date) -> 'YYYY-MM' | null`**: archive file name stem (§9).
```js
daysBetween('2026-11-23', '2026-12-02');   // 9
addDays('2026-12-02', -7);                 // '2026-11-25'   (archive cutoff)
today({ PROMA_TODAY: '2026-12-02' });      // '2026-12-02'
```

## text.mjs

File content as `{ text, eol, bom, mixed }`. `text` is LF-normalized without BOM, `eol` is `'\n'` or `'\r\n'` (dominant style, CRLF wins ties), `mixed` is true if both styles occurred (the minority style is lost on write, so `writeAll` refuses to rewrite such a file without `forceEol`). `cleanLine(value, max?)` makes untrusted text printable on one terminal line (controls, zero-width and bidi characters to spaces, whitespace collapsed, cut to `max` with an ellipsis).

- **`readText(path) -> file`** throws `PromaError` `E_NOT_FOUND` (missing) or `E_READ` (anything else), `details.path` set.
- **`readTextIfExists(path) -> file | null`** same, but returns `null` when the file is missing.
- **`decodeText(stringOrBuffer) -> file`**, **`newText(text) -> file`** (new files: LF, no BOM), **`normalizeEol(text) -> string`**.
- **`serializeText({ text, eol, bom }) -> string`** restores EOL and BOM and never doubles `\r`. `Buffer.from(serializeText(readText(p)), 'utf8')` equals the original bytes (unless `mixed`).
```js
const f = readText('proma/INBOX.md');                       // CRLF + BOM file
writeFileSync('proma/INBOX.md', serializeText({ ...f, text: f.text.replace('a', 'b') }));
serializeText(newText('x\r\ny'));                           // 'x\ny'  (new file => LF)
```

## frontmatter.mjs (STATE frontmatter, §5)

- **`parseFrontmatter(text) -> fm`** (never throws):
  ```
  { present, closed,                        // starts with '---' / closing '---' found
    entries: [{ key, value, line }],        // file order, duplicates kept
    values: { key: value },                 // first occurrence wins; use Object.hasOwn(values, k)
    errors: [{ rule, line, message }],      // malformed-frontmatter | duplicate-key
    startLine: 1|null, endLine: number|null, bodyStartLine, body }   // body = text after the closing fence (whole text if absent)
  ```
  Absent -> one error at line 1 `no frontmatter`; unclosed -> one error at line 1 `frontmatter not closed` (leading scalar lines are still in `entries`); a non-scalar line (list item, nested, empty value, bad key) -> `malformed-frontmatter` at that line; a repeated key -> `duplicate-key` at the later line. Blank lines are tolerated.
- **`updateFrontmatter(text, changes) -> string`**: `changes` maps key to a new value (coerced with `String`) or `null` to remove. Existing keys keep their position and untouched lines keep their exact bytes; unchanged values are not rewritten; new keys are appended before the closing fence in the given order. Throws `E_FRONTMATTER` (absent/unclosed), `E_FRONTMATTER_KEY`, `E_FRONTMATTER_VALUE` (empty, multi-line or untrimmed).
- **`serializeFrontmatter([{ key, value }]) -> string`**: a new `---` block with a trailing newline.
```js
const fm = parseFrontmatter(text);  fm.values.tick_count;                       // '14'
const next = updateFrontmatter(text, { tick_count: 15, last_tick: '2026-12-03' });
updateFrontmatter(text, { flag: null });                                        // removes the key
```

## records.mjs (record files, §3)

Handles ROADMAP, BACKLOG, INBOX, ADR, archive and registered extension files. Public facade; `records-parse.mjs` / `records-edit.mjs` are internal.

### Document shape: `parseRecords(text) -> doc`

```
doc = {
  lines: string[],          // text.split('\n'); serialize(doc) === lines.join('\n') === original text
  preamble: string,         // everything before the first live `##`/`###` heading (H1, prose), verbatim
  records: [{
    id, title,              // from `### ID — title`
    line, endLine,          // heading line; last non-blank line of the record
    fields: [{ key, value, line }],   // `- key: value` lines directly after the heading, duplicates kept
    values: { key: value },           // first occurrence wins
    body, bodyLine,         // text after the field block (blank edges trimmed); first body line or null
    parts: { 'Exit criteria': { text, line }, ... }   // `#### Name` parts; text trimmed, line = heading line
  }],
  sections: [{ title, line, endLine }],   // live `## ` headings
  errors: [{ rule, line, message }],      // malformed-record (bad heading, bad field line) | duplicate-key
  boundaries: number[]      // internal: lines of every live ## / ### heading
}
```

- Lines inside fenced code blocks (``` or ~~~), inside HTML comments and the fence lines themselves are never headings, fields or parts (§2).
- A `### ` line that does not match `HEADING_RE` (e.g. a hyphen instead of an em dash) is an `errors` entry `{ rule: 'malformed-record', message: 'bad heading: <line>' }` and the whole block under it is skipped (not a record). Field-block lines starting with `- ` that do not match are `malformed-record` errors (`bad field line: ...`) and are not in `fields`. A repeated key is `duplicate-key` at the later line.
- A record's body ends at the next `### ` or `## ` heading. `## ` headings (e.g. `## Unmigrated`) are listed in `sections` and end the previous record.
- `parseRecords` itself never throws.

### Functions

- **`serialize(doc) -> string`**: byte-exact for an unmodified doc; an edited doc differs only on touched lines (§3 "MUST NOT reformat").
- **`getField(record, key) -> string | undefined`**, **`findRecord(doc, id) -> record | undefined`** (first match).
- **`hasAnswer(record) -> boolean`**, **`answerText(record) -> string`**: §10. The answer is the text under `#### Answer` after the placeholder line (or the whole part if the placeholder was deleted), with HTML comments and whitespace removed.
- **`criteria(record) -> { checked, total }`**: counts `- [ ]` / `- [x]` lines of `#### Exit criteria`.
- **`recordText(doc, idOrRecord) -> string`**: the record verbatim, heading through last content line, no trailing newline (use it to move a record to the archive).
- **`liveMask(lines) -> boolean[]`**: per line, whether it can carry structure (outside fences/comments).
- **`emptyDoc() -> doc`**.
- **`locate(doc, idOrRecord) -> record`**: resolve an id or a record object. Throws `E_NO_RECORD` or `E_DUPLICATE_ID` (several records share the id: pass the record object, which is matched by `line`).

Pure edits, each returns a **new** doc (the same object when nothing changes):

- **`setField(doc, idOrRecord, key, value) -> doc`**: replaces the first occurrence of `key` in place (one line changes), or appends `- key: value` at the end of the field block. `value` is coerced with `String` and must be one trimmed non-empty line (`E_FIELD_VALUE`); `key` must match `[a-z][a-z0-9_]*` (`E_FIELD_KEY`).
- **`removeField(doc, idOrRecord, key) -> doc`**: removes every occurrence of the key.
- **`appendRecord(doc, recordText) -> doc`**: appends one well-formed record after the last record (before any trailing `##` section) with one blank line between. Throws `E_BAD_RECORD` (not exactly one valid record starting at its heading) or `E_DUPLICATE_ID`.
- **`removeRecord(doc, idOrRecord) -> doc`**: removes the record with its trailing blank lines; removing the last record leaves exactly one trailing newline. `removeRecord(appendRecord(d, r), id)` restores the original bytes.

```js
const doc = parseRecords(readText(p).text);
const next = setField(doc, 'IN-004', 'flag', 'red');                 // only that line differs
const archived = recordText(doc, 'TASK-003');                         // verbatim, ready for appendRecord(archiveDoc, archived)
const rest = removeRecord(doc, 'TASK-003');
doc.errors.filter((e) => e.rule === 'malformed-record');              // report with file:line
```

## state.mjs (STATE.md body, §5)

- **`parseState(text) -> state`** (never throws; also what `model.state` is built from):
  ```
  { frontmatter,                          // parseFrontmatter result
    body, bodyStartLine,                  // text after the frontmatter and its first file line
    sections: [{ title, line }],          // live `## ` headings (absolute file lines)
    flags:   { present, line, entries: [{ color: 'red'|'yellow', id, reason, line }], none: boolean, errors: [{ line, message }] },
    handoff: { present, line, fields: [{ key, value, line }], values: { key: value }, errors: [{ rule, line, message }] } }
  ```
  `flags.none` is true for `- none`. `flags.errors` have no §22 rule (unparseable flag lines). `handoff.errors` carry `bad-handoff` (non-field line) or `duplicate-key`. Values are not validated here. A missing section has `present: false` and empty collections.
- **`setFlags(text, flags) -> string`**: rewrites `## Flags` from `[{ color, id, reason }]` in §5 order (red first, then yellow, then by ID) or `- none`; creates the section if missing. Keeps the blank lines after it.
- **`setHandoff(text, changes) -> string`**: merges `changes` over the existing Handoff values and rewrites `## Handoff` (canonical fields first: agent, task, state, next, uncommitted; unknown fields after). `setHandoff(text, {})` returns the text unchanged for a canonical handoff.
- **`sortFlags(flags) -> flags`**, **`replaceSection(text, title, contentLines) -> string`** (generic: replaces the lines under `## title`, keeping trailing blank lines; appends the section when missing).
```js
const st = parseState(text);  st.handoff.values.state;       // 'clean'
let t = setFlags(text, [{ color: 'red', id: 'IN-007', reason: 'unanswered 9d' }]);
t = setHandoff(t, { agent: 'codex/gpt-5.5', state: 'mid-edit', next: 'finish the test' });
t = updateFrontmatter(t, { last_tick: '2026-12-02', tick_count: 15 });   // frontmatter.mjs
```

## log.mjs

- **`appendLogLines(text, entries) -> string`**: appends lines (ready strings or `{ date, agent, subject?, event, text }`), first adding a missing trailing newline; existing lines are untouched. Returns `text` for an empty list.
- **`newestMentionDate(model.log, id) -> 'YYYY-MM-DD' | null`**: newest date of a parseable LOG line whose text names `id` as a whole token (`TASK-00` does not match `TASK-004`). For stale-task detection (§9 step 6). IDs made of `[A-Za-z0-9-]` use a token index built once per `log` object (a `WeakMap`), so n lookups over m lines cost O(n + m); other IDs fall back to a regex scan.
```js
const text2 = appendLogLines(file.text, [{ date: today(), agent, subject: 'TASK-004', event: 'started', text: 'retry backoff' }]);
newestMentionDate(model.log, 'TASK-004');   // '2026-12-01'
```

## project.mjs

**`loadProject(rootDir) -> model`** (rootDir contains `proma/`). Throws only `E_ROOT` if `rootDir` is not a directory. Missing and unreadable files are recorded, never thrown. Files under `proma/` that §2 and §18 do not name are ignored. The model is deeply frozen.

**Read limits** (this CLI runs on repos that may be hostile): a file over `MAX_FILE_BYTES` (2 MB, checked with `statSync` before reading) or that is not a regular file is skipped and recorded in `unreadable`; `decisions/`, `archive/` and registered extension directories list at most `MAX_DIR_FILES` (500) `*.md` files (the overflow is one `unreadable` entry for the directory); at most 64 MB are read in total. `check` reports each as a `missing-file` finding (`unreadableFiles`). `refusalFor(fullPath)` is the shared pre-read test (the reason, or `null`).

```
model = {
  root,                       // absolute path
  files: Map<relPath, { text, eol, bom, mixed, bytes }>,   // every file that exists and is part of the model; `bytes` = size on disk
  missing: [{ path, role }],  // role 'core' (§2 file, missing-file) | 'view' (TODO/PROGRESS) | 'optional' (CLAUDE.md, .gitattributes)
  unreadable: [{ path, message }],   // exists but cannot be read (a directory in its place, a FIFO or device, over 2 MB: `file too large (>2 MB)`, or a directory truncated at 500 files); read failures are also in `missing`
  promaDirExists,
  state: null | { file, frontmatter, body, bodyStartLine, sections, flags, handoff },   // parseState() result
  roadmap, backlog, inbox: doc | null,        // parseRecords docs; null if the file is absent
  adrs:    [{ file, doc }],   // every proma/decisions/*.md, sorted by name (check validates the names)
  archive: [{ file, doc }],   // every proma/archive/*.md, sorted by name
  log: { present, lines: [{ line, text, parsed }] },   // only lines starting `- `; parsed = parseLogLine() or null (log-malformed)
  extensions: {
    present, doc,             // EXTENSIONS.md doc
    entries: [{ prefix, file, pattern, note, line, regex, patternError }],   // one per registry record; pattern defaults to `<PREFIX>-\d{3,}`; `regex` is `{ test(id) }` (anchored; IDs over 64 chars never match), null when the pattern is outside the safe grammar of `ext-pattern.mjs`, with the reason in `patternError`
    files: [{ file, prefix, doc }],   // loaded registered files (a trailing-slash path lists its *.md files)
    skipped: [{ prefix, file, reason }]   // registry records with no file or a path outside proma/
  },
  protocol: { present, version },       // vendored proma/PROTOCOL.md: version from its line-1 marker, null if absent/unparseable
  agentsMd: null | { file, text, eol, bom, mixed, bytes,
                     blockLine, blockEndLine, blockVersion, blockStartByte },   // blockLine null if no PROMA:START (any version); blockVersion '2' | null (v1); blockStartByte = byte offset of the START line in the file (budget-agents-block)
  claudeMd: file | null,
  views: { todo: file | null, progress: file | null }   // the committed derived views
}
```

**`allRecords(model) -> [{ type, prefix, id, record, file, live }]`**, ordered ROADMAP, BACKLOG, INBOX, `decisions/`, registered extension files, then `archive/`.
- `type` is the **role of the holding file**: `'epic' | 'task' | 'in' | 'adr' | 'ext'`. In `archive/` (mixed content) it comes from the ID prefix, `'unknown'` if the prefix is not core.
- `prefix` is the ID's own prefix (`null` if not ID-shaped). A stray `IN-008` in BACKLOG therefore has `type: 'task', prefix: 'IN'` (`record-in-wrong-file`).
- `live` is `false` only for `archive/`.

**`idIndex(model) -> Map<id, entry[]>`**: every occurrence per ID; length > 1 means `duplicate-id` (live twice) or `duplicate-id-archive` (one entry has `live: false`).
```js
const model = loadProject(root);
model.state.frontmatter.values.last_tick;                       // '2026-12-02'
allRecords(model).filter((e) => e.type === 'task' && e.live);   // all live tasks
[...idIndex(model)].filter(([, hits]) => hits.length > 1);      // duplicate ids
```

## ext-pattern.mjs (EXTENSIONS `pattern:`, §18)

Registry patterns are project text, so they are never given to `new RegExp`. **`compileExtensionPattern(source) -> { matcher: { test(id) } | null, error: string | null }`** accepts only: literal characters `[A-Za-z0-9_-]`, `\d`, escaped punctuation (`\.`), classes of literals and ranges (`[A-Za-z0-9-]`), each atom optionally followed by one quantifier (`+ * ?`, `{n}`, `{n,}`, `{n,m}` with n, m <= 64), at most 64 characters. No groups, alternation, wildcards, anchors or backreferences: those give `matcher: null` and surface as a `malformed-record` "invalid pattern" finding on the registry record (that prefix's IDs are then not pattern-checked). The matcher memoizes (item, position) states, so adjacent quantifiers cannot backtrack exponentially, and an ID longer than 64 characters never matches.

## redact.mjs (secret shapes, §20)

One linear set of secret patterns shared by the `secret-pattern` rule, every finding message and the parser error messages.
- **`findSecrets(text) -> [{ name, rank, start, end }]`**, **`redactSecrets(text) -> string`** (every match of every pattern becomes `[redacted]`, not just the first), **`redactedSnippet(text, max = 200)`** (redact, then cap: a cut never leaves a secret prefix). `check/secrets.mjs` re-exports `redactSecrets`.
- `check/finding.mjs` `finding()` runs every message through `redactSecrets` and caps it at 400 characters, so no rule can echo a secret it quoted. The parsers (`records-parse`, `state`, `frontmatter`) quote offending lines with `redactedSnippet`.
- Rules for new patterns: no nested quantifiers, no lazy group before `\s*$`, and patterns that scan prose start only at the beginning of a character run (lookbehind), so a long line stays linear.

## hook.mjs and commands/hook.mjs (SessionStart)

`buildContext(root, today)` builds one context line of at most 400 characters. The output is prompt-injection safe: only validated values are echoed (`current_task` and Handoff `task` must be `none` or a final/provisional TASK id, else `unknown`; the task status must be a `taskStatus` member, else omitted; dates only when valid; counts). Titles and free text from records are never included. STATE.md over 256 KB gives a static generic message; BACKLOG/INBOX over 2 MB and non-regular files are skipped. `readStdin(stream, timeoutMs)` returns as soon as a complete JSON object has arrived, at end of stream, at 1 MB, or at the timeout (the command waits up to 1 s, so a payload sent 300 ms late is used; closed stdin returns immediately). `armDeadline(ms = 2000, exit)` (command) exits 0 after the deadline when running as a real process; a timer cannot preempt synchronous work, so parsing is linear and capped instead. The hook always exits 0.

## render.mjs (views, §13)

- **`renderViews(model) -> { todo, progress }`**: LF text with a trailing newline. A pure function of the model: ages are measured to STATE `last_tick`, never to today. Rendering `test/fixtures/v2-valid` and all 43 non-stale `v2-invalid` fixtures reproduces their committed views byte for byte, and the shipped templates reproduce `spec/templates/TODO.md` / `PROGRESS.md`.
- **`renderTodo(model)`**, **`renderProgress(model)`**: one view each.
- `render --check` / `stale-view`: compare `renderViews(model).todo` with `model.views.todo.text` (both LF).

Rules the spec leaves open, as implemented (also documented in the hand-off notes):
- Only records with a valid final/provisional ID, held by the file of their own type, are listed or counted (a stray `IN-008` in BACKLOG or `TASK-9` is skipped).
- Duplicate IDs: the later record wins (live beats archive), so a duplicate does not double-count.
- An empty table prints `_none_` in place of the whole table. Missing `last_tick` renders `As of unknown` and empty ages; an `opened` after `last_tick` renders `0d`.
- Only the title cell is escaped (`|` becomes `\|`); `Blocked by` and `Affects` are the raw field text, with `none` rendered as an empty cell.
- `Recent activity` takes the last 10 lines that start with `- ` in LOG.md (grammar not required), newest first, verbatim.
```js
const { todo, progress } = renderViews(loadProject(root));
const stale = todo !== model.views.todo?.text;
```

## git.mjs

`execFileSync('git', ...)` with no shell, 5 s timeout. Nothing throws; failures become `null`/`false`.

- **`gitAvailable() -> boolean`**, **`isRepo(dir) -> boolean`** (inside a work tree; false for a missing dir).
- **`currentBranch(dir) -> string | null`** (null: no repo, detached HEAD, no git; works in a repo with no commits).
- **`defaultBranch(dir) -> string | null`**: `origin/HEAD` target (without the `origin/` prefix), else the local `main`, else `master`; null if undeterminable or not a repo.
- **`porcelain(dir, pathspec?) -> string[] | null`**: `git status --porcelain [-- pathspec]` lines (`[]` = clean, status columns intact, e.g. `' M proma/a.md'`); null if not a repo or git is missing. `DIRTY` in §8 is `porcelain(root, 'proma/')?.length > 0`.
```js
const onDefault = currentBranch(root) !== null && currentBranch(root) === defaultBranch(root);
const dirty = (porcelain(root, 'proma/') ?? []).length > 0;
isRepo(root);                                            // false when git is missing: callers skip the git steps
```

## fsx.mjs

- **`writeAll(rootDir, files, { backup = false, now = new Date(), forceEol = false } = {}) -> { written, created, backedUp, removed, backupDir }`**: `files` is `[{ path, content, backup? }]`; `content: null` deletes the file. Every path must resolve inside `rootDir` (relative or absolute-inside; `..`, empty, NUL, the root itself, duplicates are rejected before anything is written, `E_PATH`). Returns root-relative POSIX paths sorted by path.
  - **Order.** Validate everything (paths, symlinks, mixed EOL), write temp files (`.<name>.<hex>.tmp` in the target directory), copy the originals to the backup directory, then rename in *commit order*: new files and `proma/archive/` files first, other replacements next, deletions after that and `proma/STATE.md` LAST (the commit marker: a failed run never bumps `last_tick`, and a record is stored in the archive before it leaves BACKLOG). Parent directories are created.
  - **Backups.** `backup: true` (option, every target) or `backup: true` on an entry (that file) copies each EXISTING original, before anything is replaced, to `proma/.backup/<YYYYMMDD-HHMMSS>[-n]/<original relative path>` (`fsx-backup.mjs`). A backup is never overwritten: every run that backs something up creates a new directory (`-1`, `-2`, ... when the second is taken). `backedUp` lists the copies, `backupDir` the directory (`null` when nothing was backed up). Nothing is ever written next to a user file; `init` adds `proma/.backup/` to `.gitignore`.
  - **Symlinks and junctions** (`fsx-safe.mjs`). Inside `proma/` no path component may be a link (E_PATH, also for the backup directory). Elsewhere a link must resolve inside the real project root; a linked FILE is written through to its target (the link survives), a linked directory is followed, a link that leaves the root or dangles is refused. Deleting a linked file removes the link. `resolveInside` itself stays lexical.
  - **Mixed line endings.** Rewriting an existing file whose text has both CRLF and LF throws `E_MIXED_EOL` (nothing written) unless `forceEol` (CLI: `--force-eol`).
  - Failure: throws `PromaError` `E_WRITE` with `details = { changed: string[], failed: string, backups: string[], backupDir? }` (files already replaced, the file that failed, backup copies made); temp files are always removed. There is no rollback: the backups are the recovery path. `E_ARGS` for a malformed `files` argument.
  - Content is written as UTF-8; pass the string from `serializeText(...)` to keep EOL and BOM.
- **`resolveInside(rootDir, path) -> absolutePath`**: the lexical path check used by `writeAll`; throws `E_PATH`.
- **`fsx-safe.mjs`**: `linkInfo(root, rel) -> { link, real, inside, at, last }`, `sameFile(root, relA, relB)`, `refuseLinksInProma(root, rel)`, `safeTarget(root, rel, abs, isDelete)`. **`fsx-backup.mjs`**: `BACKUP_ROOT`, `GITIGNORE_LINE`, `ignoresBackups(text)`, `stamp(date)`, `backupItems`.
```js
const r = writeAll(root, [{ path: 'proma/TODO.md', content: views.todo, backup: true }, { path: 'proma/PROGRESS.md', content: views.progress }]);
r.written;   // ['proma/PROGRESS.md', 'proma/TODO.md']
r.backupDir; // 'proma/.backup/20261202-130509' (null when TODO.md did not exist)
writeAll(root, [{ path: '../x', content: '' }]);   // throws E_PATH
```

## guard.mjs (protocol skew, §21)

**`assertWritable(model, tool = TOOL)`** throws `PromaError` `E_SKEW` when STATE's `protocol:` is not `MAJOR.MINOR`, is another MAJOR or a newer MINOR than the tool, or the vendored `proma/PROTOCOL.md` marker is (an older MINOR, a missing `protocol:` key and an unparseable marker pass; `check` reports those). Used by `tick`, `render` (not `--check`), `finalize-ids`, `upgrade`, `uninstall` (not `--purge`) and `init --force`. Also exports `TOOL` and `skewError(what, version, tool)`.

## install-record.mjs, json-scan.mjs, precommit.mjs

- **`proma/.install.json`** (`install-record.mjs`: `parseInstallRecord`, `serializeInstallRecord`, `mergeRecord(prior, added, gemini)`, `wasAdded(record, token)`) records what `init` ADDED to files the user may own: `{ gemini?, imports?: ['CLAUDE.md', ...], gitattributes?: true, gitignore?: true }`. `uninstall` undoes only those; the `.gitattributes` and `.gitignore` lines stay until `--purge`.
- **`lossyReasons(rawJson) -> string[]`** (`json-scan.mjs`): numbers JSON would respell (`1.0`, `1e3`, `-0`, above 2^53) and duplicate keys. The Gemini merge refuses to rewrite a file when this is not empty.
- **`HOOK_CONTENT`, `LEGACY_HOOK_CONTENT`, `isInstalledHook`** (`precommit.mjs`): the pre-commit hook (`proma` on PATH, then `node_modules/.bin/proma`, then `npx --no-install proma-cli@<version>`, else a warning and exit 0; it never installs).

## tick.mjs notes

`planTick(model, today, { force, agent, logAgent, specDir })`: `agent` (from `--agent` / `PROMA_AGENT`) is written to `last_agent` and the LOG lines; without it `last_agent` is kept and LOG lines use `logAgent` (default `proma-cli/unknown`; the command passes `proma-cli/<version>`). Throws `E_SKEW` (guard) and `E_UNREADABLE` (a needed file exists but cannot be read; unreadable views are skipped with a note). A terminal record that cannot be archived (malformed) stays in place with a warning naming its ID; one already stored identically in `archive/` is only dropped from its live file (a half-finished tick can be re-run). The summary is passed through `cleanLine` (controls and bidi stripped, the next-task title capped at 80). `planTick` returns `{ due, changes, summary, warnings, counts }`: `warnings` are the problems the tick worked around (malformed records, unreadable views, duplicate IDs); they are not part of `summary`, and the command prints them on stderr.

## Command conventions

Every command module (`cli/commands/<name>.mjs`) follows these five rules. A new command (such as `migrate`) must too; `test/unit/conventions.test.mjs` and `test/unit/help.test.mjs` check them for every command that exists.

A command module default-exports `{ name, summary, usage, run(args, io) -> exit code }`. `io` is `{ cwd, env, stdout(s), stderr(s) }` (`stdin` is a string only in tests). `cli/proma.mjs` dispatches and answers `--help`/`-h` itself before `run` is called, so a command never handles help.

**1. Root (`root.mjs`).** Every command accepts `--root <dir>` and finds its project with `resolveRoot({ root, cwd })`:
1. an explicit `--root` wins (resolved against `io.cwd`);
2. otherwise walk up from `io.cwd` to the nearest directory containing `proma/STATE.md`, stopping at the filesystem root;
3. otherwise `io.cwd` itself (the command then reports "no ProMa project", or, for `init`/`uninstall`, works there).

`hasProma(root)` (a `proma/` directory exists) is what "there is a project" means to commands that can repair or lint a broken one (`check`, `tick`, `next-id`, `tick-status`, `finalize-ids`, `hook`); `render` and `upgrade` need `isProjectRoot(root)` (`proma/STATE.md`). `init` is the exception to the walk-up: it targets `--root` or `io.cwd` exactly (`init` from `src/deep` scaffolds `src/deep/proma`), and refuses with exit 1 when a strict ancestor already has `proma/STATE.md` (`findEnclosingProject`), unless `--nested` is given. That check is skipped when the target is itself a project (then `init` says "already set up", or re-scaffolds with `--force`).

**2. Arguments (`args.mjs`).** One parser: `parseArgs(args, { flags, values, aliases, positionals: { min, max } })` returns `{ ok: true, flags: Set, values: { '--root': 'x' }, positionals }` or `{ ok: false, error }`. A value option takes `--opt value` or `--opt=value` and never swallows a following `--flag` (`tick --agent --force` is an error); an empty value is an error; `--` ends option parsing; an unknown option, a flag given a value, too many or too few positionals are errors. The default is NO positionals, so a command that takes none rejects them (`proma render x`). Wrap it with `parseOrUsage(io, name, usage, args, spec)` from `cli-util.mjs`, which prints `proma <name>: <error>` plus the `Usage:` line on stderr and returns `{ exit: 2 }`.

**3. Exit codes.** Defined as `EXIT` in `cli-util.mjs`; documented in every `--help` and in `proma --help`.

| Code | Meaning |
|---|---|
| 0 | success (including `--dry-run`, "nothing to do", a fresh tick) |
| 1 | the project needs attention: `check` errors, a stale `render --check`, an overdue `tick-status`, a refused write (protocol skew, mixed line endings, a symlink in `proma/`, a failed write), an existing project (`init`), nesting (`init`), a corrupt STATE, and "no ProMa project here" |
| 2 | usage error (unknown option, missing value, stray argument, bad agent id or prefix) or an internal/unexpected error (a bug or a closed stdout, reported as `proma <name>: <message>` without a stack; set `PROMA_DEBUG` for one) |

Exceptions, both deliberate: `tick-status` returns **2** (not 1) for "no proma/ here", so a script can tell "overdue" (1) from "not a project" (2); `hook session-start` returns **0** whenever it ran, even outside a project or after an internal fault (errors go to stderr), because a hook must never fail a session. `failWith(io, name, err)` maps a `PromaError` to its code (`exitFor`: `E_ARGS` is 2, every other code is 1) and rethrows anything else, which the dispatcher turns into exit 2.

**4. Streams.** Primary results go to **stdout**: `check` findings (or `--json`), `tick` and `finalize-ids` summaries and mappings, the written-file list of `init`/`upgrade`/`uninstall` (and the backup line), `render` messages, the ID `next-id` prints (and nothing else), the `tick-status` line, the `hook` context. Warnings, notes and errors go to **stderr**: `tick` warnings (`warning: ...`), `init` notes (hook snippet, a symlink left alone) and warnings, every usage and "no project" message, every refusal. `check` prints its one-line summary (`proma check: ok`) on stderr as a trailer, so stdout is exactly the findings (empty for a clean project).

**5. Help.** A command's `usage` is its full help text, built with `buildHelp({ synopsis, description, options, attention | exitCodes, example })` and `ROOT_OPTION` from `cli-util.mjs`: the `Usage:` line, a description, the options (with `--root` and `-h, --help`), the exit-code table and one example, ending with a single newline. `proma <command> --help` prints exactly `usage`; usage errors print only its first line. `proma --help` lists every registered command (in `COMMANDS`, including ones whose module is not built yet: the dispatcher says "not available in this build yet", exit 2) and the conventions above. `loadCommand(name)` returns `null` only when `cli/commands/<name>.mjs` does not exist; any other import failure is an internal error (exit 2).

**Shared helpers (`cli-util.mjs`).** `EXIT`, `parseOrUsage`, `usageError`, `usageLine`, `noProject(io, name, root, { what, code })`, `exitFor`, `failWith`, `buildHelp`, `ROOT_OPTION`, and the plan cycle used by `init`/`upgrade`/`uninstall`: `readIf(root, rel)`, `applyPlan(root, plan, { forceEol })`, `report(io, command, plan, result)`, `execute(io, command, root, build, { forceEol })` (runs `build()`, which returns `{ error, exitCode? }` or a change set, then applies and reports it).

---

## Module map and sizes

`spec` (constants) <- `clock`, `text`, `redact`, `frontmatter`, `records` (+ internal `records-parse`, `records-edit`) <- `state`, `ext-pattern`, `project`, `log` <- `render`, `hook`. `git`, `fsx` (+ `fsx-safe`, `fsx-backup`), `errors` stand alone; `guard` reads the model; `tick`, `init`, `upgrade`, `uninstall`, `inject`, `gemini-settings` (+ `install-record`, `json-scan`, `precommit`) build change sets for `writeAll`; `finalize` plans ID rewrites. `root`, `args` and `cli-util` serve the command modules (see "Command conventions"). `cli/proma.mjs` dispatches to `cli/commands/<name>.mjs`. Every file is <= 400 lines and every function <= 50 lines (enforced by `test/unit/constraints.test.mjs`, which also enforces "node: builtins only").
