# Test fixtures

Every fixture is a small, fully synthetic project: the fictional **Lighthouse** weather-station project (D12). No real project names, titles, numbers or people appear in any fixture. The corpus is the contract for `proma check`, `render`, `tick` and `migrate` (Phases 3 and 4) and the evidence for PROTOCOL.md rule coverage.

## Conventions

- The frozen "today" is **2026-12-02**. Tools under test need a today override (suggested: env `PROMA_TODAY`).
- A fixture root holds `proma/` plus, where relevant, `AGENTS.md`, `CLAUDE.md` and `.gitattributes`.
- v2 fixtures carry a **stub** `proma/PROTOCOL.md` (only the `<!-- proma-protocol: 2.0 -->` marker) to keep the corpus small. A harness may overlay the real `spec/PROTOCOL.md`.
- Line endings: `* text=auto eol=lf` is set in the repo, so all fixtures are LF except `v1-drifty`, which is `-text` so its deliberate CRLF and BOM bytes survive. Check with `git ls-files --eol test/fixtures/v1-drifty`.
- Each `v2-invalid/<name>/` is `v2-valid` with **exactly one** mutation, plus `expect.json` (`rule`, `severity`, `file`, `line`, `message`; `prev` points at the previous snapshot for `illegal-transition`; `strict_severity` where `--strict` escalates). A check implementation passes when it reports exactly that one finding and nothing else.
- `provisional-id` assumes the checker believes it is on the default branch (the mutation is a provisional ID in the files; the branch comes from git or a flag).
- The reference checker used to build these fixtures was a throwaway script; the Phase 3 CLI is the real implementation and these fixtures are its first tests.

## v2-valid

`v2-valid/` is a complete, `check`-clean project in the state right after the tick of 2026-12-02 (`tick_count: 14`).

| Feature | Where |
|---|---|
| 2 live epics (`open`, `pending_closure`) and a closed epic in the archive | `proma/ROADMAP.md`, `proma/archive/2026-11.md` |
| 6 live tasks covering `open`, `in_progress`, `blocked` (list of IN and TASK), `done`, `cancelled`, plus 2 archived | `proma/BACKLOG.md` |
| IN items in every status and every gate; yellow and red flags; an answer applied after the tick | `proma/INBOX.md` (IN-003 `answered`, IN-004 yellow, IN-007 red, IN-006 `resolved`) |
| 1 ADR (accepted) with its review IN | `proma/decisions/ADR-001-use-stock-map-component.md`, IN-006 |
| An archive month | `proma/archive/2026-11.md` |
| EXTENSIONS with one custom prefix (`OBS`) and its file | `proma/EXTENSIONS.md`, `proma/observations.md` |
| Derived views matching a fresh render | `proma/TODO.md`, `proma/PROGRESS.md` |
| AGENTS.md carrying the shipped block between user prose, a `@AGENTS.md` CLAUDE.md, `.gitattributes` | fixture root |

## Rule to fixture map (PROTOCOL.md section 22)

Every check rule has at least one fixture under `v2-invalid/`. Where a rule has two, the severity or variant is in parentheses.

| Rule | Sev | Spec section | Fixture(s) in `v2-invalid/` |
|---|---|---|---|
| `missing-file` | E | 2 | `missing-file` |
| `malformed-frontmatter` | E | 5 | `malformed-frontmatter` |
| `missing-frontmatter-field` | E | 5 | `missing-frontmatter-field` |
| `unknown-field` | W | 4, 5 | `unknown-field` (warning), `unknown-frontmatter-key` (warning) |
| `duplicate-key` | E | 3 | `duplicate-key` |
| `malformed-record` | E | 3 | `malformed-record` |
| `record-in-wrong-file` | E | 2 | `record-in-wrong-file` |
| `status-section` | W | 3 | `status-section` |
| `missing-field` | E | 4 | `missing-field` |
| `missing-section` | E | 4 | `missing-section` |
| `bad-enum` | E | 6 | `bad-enum` |
| `bad-date` | E | 3 | `bad-date` |
| `bad-id` | E | 7 | `bad-id` |
| `duplicate-id` | E | 7 | `duplicate-id` |
| `duplicate-id-archive` | E | 7 | `duplicate-id-archive` |
| `unregistered-prefix` | W | 18 | `unregistered-prefix` |
| `provisional-id` | W, E strict | 7, 17 | `provisional-id` |
| `bad-blocked-by` | E | 4, 7 | `bad-blocked-by` |
| `epic-in-blocked-by` | E | 4 | `epic-in-blocked-by` |
| `dangling-blocked-by` | E | 7 | `dangling-blocked-by` |
| `dangling-ref` | E | 7 | `dangling-ref` |
| `blocked-mismatch` | E, W | 4 | `blocked-mismatch` (error), `blocked-mismatch-warning` (warning) |
| `closed-mismatch` | E | 4 | `closed-mismatch` |
| `illegal-transition` | E | 6 | `illegal-transition` |
| `answered-without-answer` | E | 10 | `answered-without-answer` |
| `epic-signoff-missing` | E | 11 | `epic-signoff-missing` |
| `epic-open-tasks` | E | 11 | `epic-open-tasks` |
| `bad-pointer` | E | 5 | `bad-pointer` |
| `bad-handoff` | E | 5 | `bad-handoff` |
| `bad-agent` | W | 15 | `bad-agent` |
| `adr-filename-mismatch` | E | 12 | `adr-filename-mismatch` |
| `archive-non-terminal` | E | 9 | `archive-non-terminal` |
| `bad-archive-name` | W | 9 | `bad-archive-name` |
| `log-malformed` | W | 14 | `log-malformed` |
| `stale-view` | W | 13 | `stale-view` |
| `budget-state` | W | 19 | `budget-state` |
| `budget-agents-block` | W | 19 | `budget-agents-block` |
| `block-missing` | W | 2 | `block-missing` |
| `protocol-skew` | E major, W minor | 21 | `protocol-skew` (error), `protocol-skew-minor` (warning) |
| `unmigrated-content` | W | App. B | `unmigrated-content` |
| `secret-pattern` | W | 20 | `secret-pattern` |

All 41 rules in section 22 are covered by 44 fixtures. The rules of sections 3 to 21 that are not check rules are behavioral (boot, tick, answers, async, git). They are exercised by the conformance scenarios of Phase 7 and by unit tests that run `tick` and `migrate` on these fixtures; the static inputs are:

| Behavioral rule (section) | Input fixture |
|---|---|
| Tick archives terminal records older than 7 days, resolves `answered`, flags stale IN (3d/7d), regenerates views (9) | `v1-clean` and `v1-drifty` after `migrate`; or `v2-valid` with `PROMA_TODAY` advanced by 8 days |
| Answers: placeholder, status flow, unblocking (10) | `v2-valid` IN-003, IN-004, IN-007; `v2-invalid/answered-without-answer` |
| Epic close gate (11) | `v2-valid` EPIC-03 + IN-005; `v2-invalid/epic-signoff-missing`, `epic-open-tasks` |
| Boot relay guard (8): `mid-edit` Handoff, `DIRTY` with another `last_agent` | derive from `v2-valid` by editing `## Handoff` (not stored as a fixture) |
| IDs: mint max+1 across live and archive (7) | `v2-valid`: next TASK is 009, next IN is 008, next ADR is 002, next EPIC is 04 |
| Provisional IDs and `finalize-ids` (7, 17) | `v2-invalid/provisional-id` (input for finalize) |
| Migration mapping (Appendix B) | `v1-clean`, `v1-drifty` |
| Budgets: block at most 20 lines and 1.5 KB, skill at most 150 lines (19) | repo-level unit tests on `spec/agents-block.md` and `skills/` |

## v1 fixtures (migration inputs)

Both are synthetic v1 projects in the v1 plugin's format (bold-key fields, status sections). Expected outcome after `migrate`: `check`-clean, with every v1 value findable in a field, in `note:`, or under `## Unmigrated`.

### v1-clean

A tidy v1 project: `CLAUDE.md` with user prose before and after the verbatim v1 `<!-- PROMA:START -->` block; gate types `resource` and `methodology`; `Blocking: TASK-001 | TASK-010` (pipe-separated); task-to-task `blocked_by`; inbox placeholders `<!-- Human fills in here -->` and `<!-- Fill in your answer here -->`; an `answered` and a `resolved` item with real answers; a v1 ADR with INDEX; archive README plus one dated archive file.

### v1-drifty

A messy long-lived v1 project (CRLF and BOM in `proma/INBOX.md`). Drift inventory:

| Drift | Where |
|---|---|
| Done tasks under `## Active`, `## Completed` empty | `proma/BACKLOG.md` |
| Free-text statuses `done (shipped v2)`, `🏆 done`, `✅ done`, `in_progress (notebook shipped, awaiting review)`, `blocked (TASK-029)`, `blocked (IN-007)` | `proma/BACKLOG.md` lines 12, 22, 32, 42, 75, 106 |
| `blocked_by: (empty — TASK-018 done)` | `proma/BACKLOG.md` line 66 |
| `priority: normal (spawned from TASK-015)` | `proma/BACKLOG.md` line 95 |
| Field-name drift (`created`, `Opened`, `Date opened`, `started`, `stale: true`, missing `outcome`) | `proma/BACKLOG.md` |
| Duplicate `last_completed` keys, custom key `station_sync`, emoji flags, `## Weekly Summary (tick-07)`, long Progress Log | `proma/STATE.md` lines 7-9, 14-18, 20, 29-59 |
| Item with `Status: resolved` filed under `## Open`, inline `**Answer:**` plus an empty `#### Answer` placeholder | `proma/INBOX.md` IN-009, lines 67-85 |
| Placeholders `<!-- Human fills in here -->`, `<!-- Fill in your answer here -->` | `proma/INBOX.md` lines 25, 44, 84 |
| `Gate type` vs `Type` drift; gates `scope`, `advisory`, `resource`, `methodology`; `Blocking: TASK-020 \| TASK-021 \| EPIC-02`; epic sign-off shape | `proma/INBOX.md` |
| Custom `EXP` prefix under "Local Extensions" and `proma/experiments/` files | `proma/ROADMAP.md` line 51, `proma/experiments/` |
| ADR statuses `accepted`, `accepted (revisit in Q1)`, `proposed`; INDEX table | `proma/decisions/` |
| Stale TODO and PROGRESS views | `proma/TODO.md`, `proma/PROGRESS.md` |
| Hand-edited v1 block in CLAUDE.md (extra table row, changed thresholds, extra rule) | `CLAUDE.md` (migrate must write `AGENTS.md.proma-new`, not overwrite) |
| CRLF line endings and UTF-8 BOM | `proma/INBOX.md` (all 160 lines) |
