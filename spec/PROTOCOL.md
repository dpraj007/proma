<!-- proma-protocol: 2.0 -->
# ProMa Protocol 2.0

Normative. MUST, MUST NOT, SHOULD and MAY are used in the RFC 2119 sense. This file is vendored into each project as `proma/PROTOCOL.md` and is meant to be read cold by any coding agent. Sections are cited as `PROTOCOL §N`.

## 1. Purpose & scope

ProMa keeps a project's plan, work queue, human questions and decisions in plain markdown under `proma/`, so that different agents and humans can take turns on the same project and leave it consistent.

- The markdown files are authoritative. A CLI (`proma`) is an optional helper; everything it does can be done by hand with this document.
- Work is exchanged in turns. There is no locking. Unattended agents follow §17 instead.
- Terms. **Today** is the local date (`date +%F`; PowerShell: `Get-Date -Format yyyy-MM-dd`), never a guess. **Agent id** is `<harness>/<model>`. **Terminal** means task `done|cancelled`, epic `closed`, IN `resolved`. **Live files** are every file of §2 except `archive/`.

## 2. Files

Everything is UTF-8 markdown. Tools MUST read CRLF and a BOM, MUST preserve a file's existing line endings and MUST write new files with LF. Lines inside fenced code blocks and HTML comments are never records or fields.

| Path | Role | Authoritative |
|---|---|---|
| `AGENTS.md` (repo root) | Holds the instruction block (`spec/agents-block.md`) between `<!-- PROMA:START v2 -->` and `<!-- PROMA:END -->` | yes |
| `proma/PROTOCOL.md` | Vendored copy of this spec. MUST NOT be edited per project; `upgrade` overwrites it | yes |
| `proma/STATE.md` | Live pointers, flags and the handoff (§5) | yes |
| `proma/ROADMAP.md` | Epics (`EPIC-`) | yes |
| `proma/BACKLOG.md` | Tasks (`TASK-`), agent work | yes |
| `proma/INBOX.md` | Human questions (`IN-`) | yes |
| `proma/LOG.md` | Append-only event log (§14) | yes |
| `proma/EXTENSIONS.md` | Project-owned registry of custom prefixes (§18) | yes |
| `proma/decisions/ADR-NNN-<slug>.md` | One ADR per file (§12) | yes |
| `proma/archive/YYYY-MM.md` | Cold storage of terminal records (§9) | yes |
| `proma/TODO.md`, `proma/PROGRESS.md` | Derived views (§13) | no |

ROADMAP, BACKLOG and INBOX hold only their own record type. Other files under `proma/` are ignored unless registered in §18. Initial file contents are in `spec/templates/`; `init` replaces the tokens `{{PROJECT_NAME}}`, `{{PROJECT_DESC}}`, `{{DATE}}`, `{{AGENT}}` (ADR: `{{ID}}`, `{{TITLE}}`, `{{DATE}}`) and seeds EPIC-01, TASK-001 and IN-001. `init` also writes `.gitattributes` with the line `proma/LOG.md merge=union` and the AGENTS.md block, and adds `@AGENTS.md` to CLAUDE.md when that file exists or Claude Code is in use.

## 3. Record grammar

A record is a level-3 heading, then a field block, then an optional body:

```markdown
### TASK-014 — Add login rate limit
- status: open
- epic: EPIC-02
- priority: high
- blocked_by: none
- opened: 2026-11-30
```

- Heading: `^### (\S+) — (\S.*)$`. The dash is U+2014 with one space each side. The title is one line; `|` in a title is written `\|` in views.
- Fields: the lines directly after the heading, each `- <key>: <value>`. The key matches `[a-z][a-z0-9_]*`, and the value is one trimmed non-empty line. "No value" is written `none`. A repeated key is an error.
- Body: everything after the field block up to the next `### ` or `## ` heading. Named body parts are level-4 headings (`#### Context`). Free prose is allowed there.
- Lists are comma-separated (`TASK-004, IN-003`). Pipes are not list separators. Dates are valid `YYYY-MM-DD`.
- Files are flat: records in one list, no `##` groups by status. The only `##` heading allowed in ROADMAP, BACKLOG and INBOX is `## Unmigrated` (Appendix B). Text before the first record (H1, preamble) is preserved verbatim.
- A new record is appended after the last record. Tools MUST keep unknown prose and MUST NOT reorder or reformat records they did not change.

## 4. Record fields

`R` = required, `C` = required under the stated condition, `O` = optional. Value kinds are in §6 and §7. Unknown fields are a warning.

**TASK** (BACKLOG.md)

| Field | | Value |
|---|---|---|
| `status` | R | task status |
| `epic` | R | an `EPIC-` ID. There are no tasks without an epic |
| `priority` | R | priority |
| `blocked_by` | R | `none`, or comma-separated `TASK-`/`IN-` IDs. `EPIC-` is an error: point at the epic's signoff IN or a gate task instead |
| `opened` | R | date |
| `closed` | C | date; present if and only if status is `done` or `cancelled` |
| `summary` | O | one line |
| `outcome` | O | one line, written at close |
| `flag` | O | flag. Derived by the tick (§9); absent means `none` |
| `note` | O | one line. Migration puts leftover v1 status text here |

`status: blocked` requires `blocked_by` ≠ `none` (error). For `open` and `in_progress`, a `blocked_by` other than `none` is a warning, so that tick and boot get to clear it.

**EPIC** (ROADMAP.md). Body part `#### Exit criteria` holds a checklist (`- [ ]` or `- [x]`) and is required.

| Field | | Value |
|---|---|---|
| `status` | R | epic status |
| `opened` | R | date |
| `closed` | C | date; required if status is `closed` |
| `signoff` | C | the `IN-` ID of the signoff item; required if status is `pending_closure` or `closed` |
| `note` | O | one line |

**IN** (INBOX.md). Body parts `#### Question` and `#### Answer` are required; `#### Context` is optional.

| Field | | Value |
|---|---|---|
| `status` | R | inbox status |
| `gate` | R | inbox gate |
| `opened` | R | date |
| `affects` | R | `none`, or comma-separated IDs of the records the question concerns. Informational; it never blocks anything |
| `answered` | C | date; required if status is `answered` or `resolved` |
| `closed` | C | date; present if and only if status is `resolved` |
| `flag` | O | flag, derived by the tick |
| `note` | O | one line |

**ADR** (`decisions/ADR-NNN-<slug>.md`, exactly one record per file). Body parts `#### Context`, `#### Decision`, `#### Consequences` are required; `#### Options` SHOULD list at least two options.

| Field | | Value |
|---|---|---|
| `status` | R | ADR status |
| `opened` | R | date |
| `affects` | R | `none`, or comma-separated IDs |
| `superseded_by` | C | `ADR-` ID; required if status is `superseded` |
| `note` | O | one line |

## 5. STATE.md

The file starts with frontmatter: `---`, scalar `key: value` lines, `---`. No lists, nesting, quoting or inline comments; the value is everything after the first `: `. All keys are required; unknown keys are a warning.

| Key | Value |
|---|---|
| `protocol` | `MAJOR.MINOR` (`2.0`) |
| `project` | project name |
| `current_epic` | non-closed `EPIC-` ID, or `none` |
| `current_task` | non-terminal `TASK-` ID, or `none` |
| `task_started` | date, or `none` |
| `last_tick` | date of the last completed tick |
| `tick_count` | integer ≥ 0 |
| `last_agent` | agent id of the last agent that wrote `proma/`, or `unknown` |

The body is `# STATE — <project>`, then two required sections. Other `##` sections are ignored by tools.

- `## Flags`: one line per flagged IN or task, `- <yellow|red>: <ID> — <reason>`, red first, then yellow, then by ID, or `- none`. The tick regenerates it.
- `## Handoff`: fields below, as `- key: value` lines. The agent MUST rewrite it at every checkpoint and before it ends a session, and set `last_agent` to its own id.

| Handoff field | Value |
|---|---|
| `agent` | agent id |
| `task` | `TASK-` ID or `none` |
| `state` | `clean` or `mid-edit` (work on `task` is unfinished and the files are inconsistent) |
| `next` | one line: the next concrete step |
| `uncommitted` | `none`, or a one-line list of files or changes not yet committed |

## 6. Enums

Values are lowercase text exactly as written. Views render flags as 🟡/🔴; data never uses emoji.

| Name | Values |
|---|---|
| Task status | `open`, `in_progress`, `blocked`, `done`, `cancelled` |
| Priority | `critical`, `high`, `normal`, `low` |
| Epic status | `open`, `pending_closure`, `closed` |
| Inbox status | `open`, `answered`, `resolved` |
| Inbox gate | `decision`, `review`, `signoff`, `resource`, `methodology`, `info` |
| ADR status | `proposed`, `accepted`, `rejected`, `superseded` |
| Flag | `none`, `yellow`, `red` |
| Handoff state | `clean`, `mid-edit` |

Gates: `decision` choose between options; `review` look at an artifact, ADR or PR; `signoff` approve closure or delivery; `resource` grant access, budget or data; `methodology` settle an approach or method; `info` a non-blocking question that tasks SHOULD NOT wait for.

Legal status transitions. Anything else is illegal; a terminal record is never reopened (create a new one).

| Record | Transitions |
|---|---|
| Task | `open`→`in_progress`/`blocked`/`cancelled`; `in_progress`→`done`/`blocked`/`open`/`cancelled`; `blocked`→`open`/`cancelled` |
| Epic | `open`→`pending_closure`; `pending_closure`→`closed`/`open` |
| Inbox | `open`→`answered`→`resolved` |
| ADR | `proposed`→`accepted`/`rejected`; `accepted`→`superseded` |

## 7. IDs

| Kind | Final ID | Provisional ID |
|---|---|---|
| Epic | `^EPIC-\d{2,}$` | not allowed |
| Task | `^TASK-\d{3,}$` | `^TASK-[a-z][a-z0-9]{0,11}-[1-9]\d*$` |
| Inbox | `^IN-\d{3,}$` | `^IN-[a-z][a-z0-9]{0,11}-[1-9]\d*$` |
| ADR | `^ADR-\d{3,}$` | `^ADR-[a-z][a-z0-9]{0,11}-[1-9]\d*$` |

- **Mint** a new final ID as the maximum final number of that prefix across live files, `archive/` and `decisions/` filenames, plus 1. Pad to the minimum width. Write the new record in the same edit, so the ID is never in use elsewhere first.
- IDs are permanent: never reused, renamed or renumbered, even after archiving. Gaps are fine.
- **Provisional IDs** are for unattended agents only (§17). `slug` comes from the branch name: the last `/` segment lowercased, characters outside `[a-z0-9]` dropped, an `x` prefixed if it starts with a digit, cut to 12 characters; `bot` if empty. `<n>` is 1 + the highest `<n>` already used with that prefix and slug. A provisional ID MUST NOT exist on the default branch; `proma finalize-ids`, or the same steps by hand, replaces them after the merge (§17).
- `blocked_by` takes `none` or comma-separated `TASK-`/`IN-` IDs, never itself, never `EPIC-`. Every ID in a reference field MUST exist in live files or `archive/`.
- Custom prefixes (§18) are `[A-Z]{2,6}`, never a core prefix, and use the pattern their registry record declares.

## 8. Boot procedure

Run at the start of every session, in this order. Do not write anything before step 1 finishes.

1. **Preflight.** Get today's date (§1). If the project is in a git repo, run `git status --porcelain -- proma/` and remember whether it printed anything (`DIRTY`). Without git, skip it. If `proma/STATE.md` does not exist, stop (offer `init` if the user wants it).
2. **Read** STATE.md frontmatter and `## Handoff`. Apply §21 (protocol skew): stop if the project's major version is newer than you understand.
3. **Relay guard.** If `state` is `mid-edit`, or `DIRTY` and `last_agent` is not your own id, tell the human what the Handoff and `uncommitted` say and ask before resuming that task or touching its files. A clean tree with a different `last_agent` needs no warning. If unattended (§17), do not resume it: file an IN (`gate: decision`) and choose another task.
4. **Apply answers** (§10).
5. **Tick** if `last_tick` is before today (§9).
6. **Pick** the task to work on. If `current_task` is non-terminal and the Handoff allows resuming it, resume. Otherwise take the `open` task with `blocked_by: none` of the highest priority (`critical` > `high` > `normal` > `low`), preferring `current_epic`, then the lowest ID. Nothing pickable: say so and list the open IN items.
7. **Start.** When work begins: task `status: in_progress`, STATE `current_task` and `task_started`, `last_agent`, a LOG line (`started`). Tell the human the epic, task, open IN items with age and flag, and any warnings.

## 9. Tick procedure (daily)

The tick runs when `last_tick` is before today, or on request. It is mostly mechanical (`proma tick`). It MUST be idempotent within a day and MUST NOT commit. Steps:

1. **Mark answers.** Set each `open` IN whose answer exists (§10) to `answered` with `answered: <today>`, and log `answered`. Acting on the answer is the judgment half of §10's "apply": the agent running the tick does it right after the tick, as boot does.
2. **Clean references.** Remove every `done`/`cancelled` TASK and every `answered`/`resolved` IN from all `blocked_by` lists; a `blocked` task whose list becomes `none` becomes `open`.
3. **Resolve.** Set each IN that was already `answered` when this tick started to `resolved`, and set its `closed` to today. An item marked in step 1 stays `answered` until the next tick, so an agent sees it and acts on it first.
4. **Archive.** Move every terminal record whose `closed` is on or before today minus 7 days into `archive/YYYY-MM.md`, where `YYYY-MM` is the month of its `closed` date. Move the records verbatim, ordered by `closed` then ID, append to the file, create it with the H1 `# Archive — YYYY-MM` when new, and remove the record from its live file. Records in `archive/` MUST be terminal and are never edited. ADRs are never archived.
5. **Flag stale inbox.** For each `open` IN, age = today − `opened`: 7 or more days → `flag: red`, 3 to 6 → `flag: yellow`, otherwise remove the field. Only `open` items are flagged.
6. **Flag stale tasks.** An `in_progress` task is stale when 7 or more days have passed since its newest LOG line naming it (or its `opened` date if there is none). Set `flag: yellow` on stale tasks; remove `flag` from every other task.
7. **Self-heal** and log each repair as a LOG line (`healed`):
   - Recreate a missing file of §2 from its template. Never overwrite an existing file.
   - Add a missing STATE key with its neutral value (`none`, `0`, `unknown`).
   - Set `current_task` to `none` if it is missing or terminal; set `current_epic` to the first `open` epic or `none` if it is missing or `closed`.
   - Set a `blocked` task with `blocked_by: none` to `open`.
   - Duplicate IDs: report only and file an IN. Never renumber.
8. **Decision scan** (judgment, optional). An epic with 3 or more open tasks and no ADR affecting it: suggest an ADR to the human; do not create one.
9. **Re-render** the views (§13).
10. **Update STATE.** Rewrite `## Flags`, set `last_tick` to today, increment `tick_count`, set `last_agent`. Append LOG `- <today> [<agent>] - tick — <counts>`. Print a summary: archived, flagged, healed, next task.

## 10. Inbox answers

Each IN has `#### Answer`, which contains this exact placeholder line when it is created:

```markdown
<!-- answer below this line -->
```

- An **answer exists** if, after that line, any text other than whitespace and HTML comments exists before the next heading. If the placeholder was deleted, any such text under `#### Answer` counts. Text must not contain a line beginning `### `.
- Status flow: `open` →(boot or tick, answer found)→ `answered` →(tick)→ `resolved`. An `open` item with no answer MUST stay `open`; an item whose status is `answered` or `resolved` MUST contain an answer.
- To **apply** an answer: set `status: answered` and `answered: <today>`; read the answer and act on it; remove the IN from every `blocked_by` and open the tasks whose list became `none`; update the records it concerns (an ADR gets `accepted` or `rejected`; an epic signoff follows §11); log `answered`.
- Humans answer by editing INBOX.md with any editor. An agent MUST NOT answer for them, whatever the age.
- File an IN, and stop work on that task, before: changing epic scope, closing an epic, any irreversible external effect (message, deploy, spend), deleting files outside `archive/`. Batch related questions into one IN (one question per item). The `info` gate never blocks.

## 11. Epics

- An epic closes only through a signoff. When every box in `#### Exit criteria` is `[x]` and every task of the epic is terminal, file an IN (`gate: signoff`, `affects: EPIC-NN`), set the epic to `pending_closure` and set `signoff: IN-NNN`.
- When that IN is answered: approval → epic `closed` with `closed: <today>` (and `current_epic` moves to the next `open` epic or `none`); rejection → epic back to `open` and the epic record keeps `signoff` for history.
- Epics are listed in file order. They do not block each other; use `blocked_by` on tasks.

## 12. ADRs

- File `proma/decisions/ADR-NNN-<slug>.md` (`<slug>` is the lowercase hyphenated title, at most 50 characters; the ID in the filename MUST equal the ID in the heading). Provisional: `ADR-<slug>-<n>-<title-slug>.md`.
- Write an ADR for any decision that rules out a real alternative, and MUST write one after 3 failed attempts at the same problem. A `proposed` ADR that needs human approval gets an IN (`gate: review`, `affects: ADR-NNN`). Only the human accepts decisions that change scope.
- ADR statuses are in §6. An accepted ADR is never edited in substance: supersede it.

## 13. Views

`TODO.md` and `PROGRESS.md` are derived and non-authoritative: tools regenerate them, humans and agents MUST NOT hand-edit them, and when they disagree with the record files the record files win. They are a pure function of the other `proma/` files, with ages measured to `last_tick`. Both start with the comment line `<!-- DERIVED VIEW — generated by proma render from the record files; do not edit -->`, then `# TODO — <project>` (or `# PROGRESS — <project>`), then `As of <last_tick> (last tick).`

`TODO.md`:
- `## Agent queue`: tasks `in_progress`, `open`, `blocked`, in that status order, then by priority, then ID. Columns `ID | Title | Priority | Status | Epic | Blocked by | Flag`.
- `## Human queue`: IN `open` then `answered`; inside `open`: red, yellow, none, then oldest `opened`, then ID. Columns `ID | Title | Gate | Status | Age | Flag | Affects`. `Age` is `<n>d`.
- Flag columns show 🟡 or 🔴, else are empty. An empty queue prints `_none_`.

`PROGRESS.md`:
- `## Epics`: live epics in file order, columns `Epic | Title | Status | Tasks done | Criteria`. `Tasks done` is `done/total` over the epic's non-cancelled tasks in live files and archive; `Criteria` is `checked/total`.
- `## Counts`: three lines `- tasks: open N, in_progress N, blocked N, done N, cancelled N`, `- inbox: open N, answered N, resolved N`, `- decisions: proposed N, accepted N, rejected N, superseded N` (live files only).
- `## Recent activity`: the last 10 LOG lines, newest first, verbatim.

A stale or missing view is a warning only (`check`); `render --check` fails in CI. Without the CLI, rebuild them by hand from these rules or leave them and say so in the Handoff.

## 14. LOG.md

Append-only: H1 `# LOG — <project>`, then one line per event, newest last:

```
- 2026-12-02 [codex/gpt-5.5] TASK-014 closed — limiter merged
```

Grammar: `^- (\d{4}-\d{2}-\d{2}) \[(\S+)\] (\S+) ([a-z-]+) — (.+)$`: date, agent id, subject (an ID, or `-` for project-wide events), event, text. Events: `init opened started closed blocked unblocked cancelled answered resolved archived healed tick handoff note finalized migrated`. Never edit or delete an existing line. Concurrent branches merge it with `proma/LOG.md merge=union` in `.gitattributes`. Log: ID creation, status changes, answers, ticks, handoffs, and each self-heal repair. Not logged: file contents or secrets (§20).

## 15. Attribution

- Agent id: `<harness>/<model>`, matching `^[a-z0-9][a-z0-9._-]*/[A-Za-z0-9][A-Za-z0-9._:+-]*$`, e.g. `claude-code/opus-5.5`. Use `<harness>/unknown` if the model is unknown and `unknown` only when migrating.
- Every session that writes `proma/` sets `last_agent` and the Handoff `agent` to its id, and uses it in LOG lines.
- Commit trailer: `Proma-Agent: <harness>/<model>`.

## 16. Git rules

- Interactive agents MUST NOT commit, push or merge without the human's go-ahead in the current session. Hooks, `init`, `tick`, `render`, `migrate` and `upgrade` never commit.
- When asked to commit: include the `proma/` changes that belong to the work in the same commit; use conventional subjects (`chore(pm): …` for pure ProMa bookkeeping, `feat(task): TASK-014 …`, `docs(adr): ADR-003 …`); add the trailer of §15.
- `.gitattributes` MUST contain `proma/LOG.md merge=union`. A pre-commit hook running `proma check` is recommended.
- The default branch is `origin/HEAD` when it exists, otherwise `main`, then `master`.
- Never put secrets or file contents in commit messages (§20).

## 17. Async mode (unattended agents)

An agent with no human in the session (CI, a cloud agent such as Jules, `codex exec`) is unattended. It MUST:

- work and commit on its task branch only, never on the default branch;
- use provisional IDs for everything it creates (§7). Epics have no provisional form, so it MUST NOT create an epic: it files an IN (`gate: decision`) proposing one;
- never wait on INBOX: file IN items, list them in the PR body, and continue with another task or stop;
- not edit STATE.md. Put the Handoff (agent, task, state, next, uncommitted) and a summary of ProMa changes (new IDs, status changes, open IN items) in the PR body; an interactive agent applies it to STATE after the merge;
- run the tick only when overdue and when it is editing `proma/` anyway.

After the merge, `proma finalize-ids` (or by hand) assigns final IDs: process provisional IDs by `opened` date, then `<n>`; mint each the next final number (§7); rewrite every reference in `proma/`, rename ADR files, and log `finalized`. CI SHOULD run `proma check --strict` on the default branch, where a provisional ID or duplicate ID is an error.

## 18. EXTENSIONS.md

A project-owned registry of custom ID prefixes. The spec is never edited per project; local conventions live here. Each record's heading ID is the prefix:

```markdown
### OBS — Field observations
- file: observations.md
- pattern: OBS-\d{3,}
```

| Field | | Value |
|---|---|---|
| `file` | R | path under `proma/` (a file, or a directory ending in `/`) that holds the records |
| `pattern` | O | ID pattern in a restricted grammar: literals, `\d`, escaped punctuation, character classes like `[A-Za-z0-9-]`, and a single-atom quantifier (`+ * ? {n} {n,} {n,m}`); no groups, alternation or backreferences; at most 64 characters. Default `<PREFIX>-\d{3,}`. A pattern outside the grammar is a `malformed-record` error |
| `note` | O | one line |

Registered files follow §3 for headings and fields; IDs must be unique across live files and archive. An ID-shaped heading with an unregistered, non-core prefix is a warning.

## 19. Budgets

Exceeding a budget is a warning.

| Budget | Limit |
|---|---|
| `STATE.md` | 8 KB. Move history to LOG |
| AGENTS.md | the PROMA block starts within the first 20 KiB (Codex stops reading project docs at 32 KiB) |
| Instruction block (shipped) | at most 20 lines and 1.5 KB |
| Skill file (shipped) | at most 150 lines |

## 20. Hygiene

No secrets, credentials, tokens, private keys or personal data in any `proma/` file, Handoff, LOG line, commit message or PR body. `check` scans for common patterns (`secret-pattern`). Write what was done, never the value.

## 21. Versioning and upgrade

- `protocol: MAJOR.MINOR` in STATE.md; the vendored `proma/PROTOCOL.md` carries `<!-- proma-protocol: MAJOR.MINOR -->` on line 1. A MAJOR change breaks formats and needs `migrate`; a MINOR change only adds optional fields, files or values.
- Skew: a difference in MAJOR between STATE, the vendored copy or the tool is an error and the tool MUST NOT write; a difference in MINOR is a warning. A tool older than the project MUST say so and stop writing.
- `upgrade` copies the new PROTOCOL.md over the vendored one, refreshes the AGENTS.md block, runs `check`, then updates `protocol:`. It never downgrades and refuses a project with a newer MAJOR.
- Without a CLI: replace `proma/PROTOCOL.md` and the block by hand and set `protocol:`.

## 22. Check rules

`check` reports `file:line` and exits non-zero on errors. `--strict` turns warnings into errors. Rule names are stable; each has a fixture (`test/fixtures/README.md`).

| Rule | Sev | Violation | § |
|---|---|---|---|
| `missing-file` | E | a file of §2 (except views) is missing | 2 |
| `malformed-frontmatter` | E | STATE frontmatter absent, unclosed or not scalar | 5 |
| `missing-frontmatter-field` | E | a STATE key is absent | 5 |
| `unknown-field` | W | a frontmatter key or record field not defined | 4, 5 |
| `duplicate-key` | E | a key repeated in a record, frontmatter or Handoff | 3 |
| `malformed-record` | E | heading or field line breaks the grammar | 3 |
| `record-in-wrong-file` | E | a record type in a file that does not hold it | 2 |
| `status-section` | W | a `##` heading other than `## Unmigrated` in ROADMAP, BACKLOG or INBOX | 3 |
| `missing-field` | E | a required record field is absent | 4 |
| `missing-section` | E | a required body part is absent | 4 |
| `bad-enum` | E | a value outside its enum | 6 |
| `bad-date` | E | not a valid `YYYY-MM-DD` | 3 |
| `bad-id` | E | a core-prefix ID matching no final or provisional pattern | 7 |
| `duplicate-id` | E | an ID twice in live files | 7 |
| `duplicate-id-archive` | E | an ID in a live file and in `archive/` | 7 |
| `unregistered-prefix` | W | ID prefix not core and not in EXTENSIONS | 18 |
| `provisional-id` | W, E strict | a provisional ID while on the default branch | 7, 17 |
| `bad-blocked-by` | E | `blocked_by` not `none` or a TASK/IN list | 4, 7 |
| `epic-in-blocked-by` | E | an `EPIC-` ID in `blocked_by` | 4 |
| `dangling-blocked-by` | E | `blocked_by` names no existing ID | 7 |
| `dangling-ref` | E | `epic`, `affects`, `signoff`, `superseded_by` or a STATE pointer names no existing ID | 7 |
| `blocked-mismatch` | E, W | status and `blocked_by` disagree (§4) | 4 |
| `closed-mismatch` | E | `closed` present on a non-terminal record or missing on a terminal one | 4 |
| `illegal-transition` | E | a status change not in §6 (needs the previous version, `--prev`) | 6 |
| `answered-without-answer` | E | IN `answered` or `resolved` with no answer text | 10 |
| `epic-signoff-missing` | E | epic `pending_closure` or `closed` with no valid signoff IN | 11 |
| `epic-open-tasks` | E | epic `pending_closure` or `closed` with a non-terminal task | 11 |
| `bad-pointer` | E | `current_task` or `current_epic` missing or terminal | 5 |
| `bad-handoff` | E | a Handoff field missing or invalid | 5 |
| `bad-agent` | W | agent id breaks §15 | 15 |
| `adr-filename-mismatch` | E | ADR filename ID differs from its heading ID | 12 |
| `archive-non-terminal` | E | a non-terminal record in `archive/` | 9 |
| `bad-archive-name` | W | an archive file not named `YYYY-MM.md` | 9 |
| `log-malformed` | W | a LOG event line breaking the grammar | 14 |
| `stale-view` | W | TODO.md or PROGRESS.md differs from a fresh render | 13 |
| `budget-state` | W | STATE.md over 8 KB | 19 |
| `budget-agents-block` | W | the block starts after 20 KiB of AGENTS.md | 19 |
| `block-missing` | W | AGENTS.md has no `PROMA:START v2` block | 2 |
| `protocol-skew` | E major, W minor | versions of STATE, vendored copy and tool differ | 21 |
| `unmigrated-content` | W | a `## Unmigrated` section exists | App. B |
| `secret-pattern` | W | text matching a secret pattern | 20 |

## Appendix A. Divergence from KEEL

ProMa descends from KEEL (Quill's `KEEL.md`). KEEL is unchanged; ProMa deliberately differs here (decision D13):

| Topic | KEEL | ProMa 2.0 |
|---|---|---|
| Folder, spec | `pm/`, `KEEL.md` at the repo root | `proma/`, vendored `proma/PROTOCOL.md` |
| IDs | `MS-NN`, `BL-NNN` | `EPIC-NN`, `TASK-NNN`; `IN-`, `ADR-` unchanged |
| Tick | weekly (7 days) | daily |
| Inbox staleness | yellow at 7 days, red at 21 | yellow at 3, red at 7 |
| Stale `in_progress` | 14 days without a checkpoint | 7 days without a LOG mention |
| File shape | records grouped by status sections | flat lists; status only in the field |
| Record syntax | bold fields, `##` headings | `### ID — title` plus `- key: value` |
| Inbox gates | scope, delivery, external, budget, destructive, advisory | decision, review, signoff, resource, methodology, info |
| History | Progress Log inside STATE | append-only `LOG.md` |
| Duplicate IDs | renumber the later one | never renumber; report; provisional IDs avoid them |
| Tick commits | commits `chore(pm): tick-NN sweep` | never commits |
| Indexes | `decisions/INDEX.md`, `archive/README.md` | none; views and ADR files are the index |
| Interop | single agent | `last_agent`, Handoff, trailers, async mode |
| Human gates | always-gated actions list | kept in short form (§10) |

## Appendix B. v1 → v2 field mapping

For `proma migrate`. v1 is the 1.x plugin (bold-key fields, status sections). Principle: nothing is lost; a value that cannot be mapped goes to `note:` or verbatim under `## Unmigrated` (STATE, BACKLOG, ROADMAP or INBOX, wherever it was).

**Files.** `decisions/INDEX.md`, `archive/README.md`, `archive/YYYY-MM-DD.md` (records and tables) → ADR files and `archive/YYYY-MM.md`; STATE `## Progress Log`, `## Boot Log`, `## Daily Summary`, `## Weekly Summary`, `## Self-Heal Log` → LOG lines (`- <date> [unknown] - migrated — <text>`; other history sections under `## Unmigrated`); TODO and PROGRESS are re-rendered; v1 `## Active`/`## Completed`/`## Open`/`## Resolved`/`## Closed Epics`/`## Deferred Epics` are dropped (status wins over section). `CLAUDE.md` v1 block → `@AGENTS.md`; the block moves to AGENTS.md. A "Local Extensions" section → `EXTENSIONS.md`.

**STATE.** `- **key:** value` → frontmatter. `state`, `last_completed`, `session_start` → dropped into LOG; a repeated key keeps the last value and logs the others; unknown keys → `## Unmigrated`. `current_epic`/`current_task` keep only the ID (`(none)`, empty → `none`). Open Flags with 🟡/🔴 → `## Flags` lines. `protocol: 2.0` is added.

**Task.**

| v1 | v2 |
|---|---|
| status text (`🏆 done`, `done (shipped v2)`, `blocked (TASK-029)`, `in_progress (notebook…)`) | first recognized token (emoji, case, parentheses stripped; ✅ and 🏆 mean `done`) → `status`; the full original text → `note` |
| `created`, `Opened`, `Date opened` | `opened` |
| `completed` | `closed`; a `done` task without one gets the date of its last LOG or archive mention, else `last_tick` |
| `started` | STATE `task_started` if it is the current task, else `note` |
| `stale: true` | `flag: yellow` |
| `blocked_by: (none)`, `(empty — …)`, empty | `none`; the prose → `note` |
| `blocked_by` with TASK/IN IDs | kept; EPIC IDs moved to `note` |
| `priority` with trailing prose | first token → `priority`; prose → `note`; P0–P3 → critical–low |
| `epic` | kept; missing → `EPIC-01` plus `note: epic unknown` and an IN |
| `summary`, `outcome` | kept |

**Epic.** `active` → `open`; `on_hold`, deferred → `open` plus `note`; `created` → `opened`; `exit_criteria` list → `#### Exit criteria`; `blocked_by`, `blocks` (epics) → `note`; a `pending_closure` epic needs `signoff:` (the IN with `Affects: EPIC-NN`), else it returns to `open` with a `note`.

**Inbox item.**

| v1 | v2 |
|---|---|
| `Status: pending` | `open` (`answered`, `resolved` unchanged; the status wins over the `## Open` section) |
| `Date opened`, `Opened` | `opened`; `answered` is set to `opened` if unknown; `closed` for `resolved` likewise |
| `Gate type`, `Type` | `gate`: scope→`decision`, delivery→`signoff`, external→`decision`, budget→`resource`, destructive→`decision`, advisory→`info`; `decision`, `review`, `signoff`, `resource`, `methodology`, `info` unchanged; anything else → `decision` plus `note` |
| `Blocking: A \| B` | split on `\|` or `,`; each TASK gets this IN in its `blocked_by` (if the IN is `open`) and the item lists it in `affects`; EPIC and `session` go to `affects`/`note` |
| `Informs`, `Affects` | `affects` |
| `Flag` 🟡/🔴/`yellow`/`red`/empty | `flag` text, or absent |
| inline `**Answer:**` | moved into `#### Answer` below the placeholder |
| `<!-- Human fills in here -->`, `<!-- Fill in your answer here -->` | `<!-- answer below this line -->` |
| bold request paragraphs (epic sign-off shape) | body text under `#### Question` |

**ADR.** `date` → `opened`; free-text status → first token plus `note`; `##` sections → `####`; `affects` kept.
