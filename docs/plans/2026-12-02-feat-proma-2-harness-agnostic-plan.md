---
title: "feat: ProMa 2.0 — harness-agnostic protocol, CLI, and multi-harness packaging"
type: feat
status: active
date: 2026-12-02
origin: docs/brainstorms/2026-12-02-harness-agnostic-brainstorm.md
---

# ✨ feat: ProMa 2.0 — harness-agnostic protocol, CLI, and multi-harness packaging

## Overview

ProMa v1 is a Claude Code plugin with 8 prose skills and one broken SessionStart hook. ProMa 2.0 turns it into a **protocol plus thin packaging** that works in these harnesses:
- Claude Code, Codex, Grok Build and pi.
- Google Antigravity (CLI, App and IDE), Gemini CLI and Jules.
- Anything else that reads `AGENTS.md`.

Different agents can also take turns on the same `proma/` folder (see brainstorm: docs/brainstorms/2026-12-02-harness-agnostic-brainstorm.md).

The plan has three deliverables:
1. **`spec/PROTOCOL.md` 2.0.** This is the normative definition of every file, field, enum, ID and transition. It is copied into each project.
2. **`proma-cli`.** A zero-dependency Node CLI for the mechanical work: `check`, `render`, `tick`, IDs, `migrate`, `init`, and the hook entry point.
3. **One repo that installs natively in 7+ harnesses.** It uses Agent Skills, an AGENTS.md block, and per-harness manifests, with no build step.

## Problem Statement

- **Claude-only coupling.** v1 relies on `$ARGUMENTS`, the `/proma:` namespace, a hard-coded `CLAUDE.md` target, `.claude-plugin` and Claude hook semantics.
- **The format is under-specified.** Each of the 8 skills re-describes the file formats a little differently, which causes the drift bugs below. A real v1 project shows the result:
  - Every task sits under `## Active` with free-text statuses.
  - STATE.md has grown large and holds duplicate keys.
  - An IN item is `resolved` but still filed under `## Open`.
- **v1 bugs that hurt users now:**
  - The hook never fires: wrong `hooks.json` schema, a relative path, and an ignored `{"notification":…}` output.
  - Unanswered inbox items are auto-resolved, because the placeholders don't match.
  - `answered` items are never archived.
  - `claude @proma` is described in the README but not implemented.
- **No interop story.** There is no attribution, no handoff, and no rule for async agents such as Jules that work on branches.

## Proposed Solution

Approach A, the hybrid (see brainstorm: Why This Approach):
- The **kernel** is the spec plus templates, with an optional CLI.
- The **adapters** are file placement only: the instruction block, skills, manifests and one hook.
- Markdown stays authoritative and hand-editable. The CLI is a helper and linter, never a gatekeeper.

```mermaid
flowchart LR
  subgraph Kernel
    P[spec/PROTOCOL.md<br/>vendored as proma/PROTOCOL.md]
    T[spec/templates]
    C[proma-cli<br/>check · render · tick · ids · migrate · hook]
  end
  subgraph Adapters
    B[AGENTS.md block ~15 lines]
    S[skills/proma-*/SKILL.md]
    H[hooks/hooks.json + root hooks.json]
    M[manifests: claude · codex · gemini · antigravity · pi]
  end
  P --> S & B
  T --> C
  C --> H
  S -. "CLI if available, else manual" .-> C
  B --> P
```

**Degradation ladder** (see brainstorm), each level adding to the one before:
1. File read and write only. `proma/PROTOCOL.md` is enough on its own; this covers Aider.
2. The AGENTS.md block adds automatic boot and the 6 rules.
3. Skills add procedures and slash commands.
4. The CLI adds deterministic IDs, rendering and the linter.
5. The SessionStart hook adds a guaranteed tick notice.

A git pre-commit hook running `proma check` enforces the format everywhere, independent of the levels above.

## Decisions Resolved During Planning

The SpecFlow analysis found 9 contradictions in the brainstorm, plus open questions. Each is resolved here; items marked ⚠ change something the brainstorm said.

| # | Issue | Resolution |
|---|---|---|
| D1 | GEMINI.md "never ship" vs the `--gemini-md` stub vs the extension's `contextFileName: AGENTS.md`, which would load the **extension repo's** AGENTS.md, not the project's | ⚠ The extension and plugin context is a dedicated `context/PROMA.md` (≤10 lines: "ProMa is installed. If `proma/` exists, follow the PROMA block in AGENTS.md; otherwise offer `proma init`"). Projects never get a GEMINI.md by default. `--gemini-md` is opt-in, for Code Assist users only, and warns that Antigravity will double-load. |
| D2 | `.gemini/settings.json` `context.fileName: ["AGENTS.md"]` would **stop** Gemini loading an existing GEMINI.md | Write `["AGENTS.md","GEMINI.md"]`. Merge into existing JSON; never overwrite it. Only write it when `.gemini/` exists or with `--gemini`. |
| D3 | "Turn-taking, no locking" vs Jules running at the same time as a local session | Interactive agents take turns and mint final IDs. ⚠ Unattended agents mint **provisional IDs** (`TASK-<slug>-<n>`), and `proma finalize-ids` assigns final numbers after merge and rewrites references. The CI duplicate-ID check remains as a backstop. This resolves the brainstorm's open question. |
| D4 | "Ask before committing" vs unattended agents vs the v1 tick committing | Interactive: nothing ever commits without the human's OK in the session; hooks and tick never commit. Unattended: commit only to the task branch, and state changes go in the PR body. |
| D5 | The dirty-tree warning fires on boot's own writes | Boot runs `git status --porcelain proma/` as its **first** action, before writing anything. It warns only if `last_agent` ≠ the current agent, or if the Handoff says `mid-edit`. With no git, it skips the check. |
| D6 | The 15-line block can't carry formats, and Jules has no skills | The block's first line says to read `proma/PROTOCOL.md` before editing anything in `proma/`. Formats live only in PROTOCOL.md. |
| D7 | `check` view freshness vs views rendered by hand when there is no CLI | Views (`TODO.md`, `PROGRESS.md`) are derived and non-authoritative. A stale view is a **warning**, and `render --check` fails only in CI. |
| D8 | Hook commands need a plugin-root path that differs per harness | ✅ Decided by the spike (`docs/spike-results.md`). `hooks/hooks.json` uses `node "${CLAUDE_PLUGIN_ROOT}${extensionPath}/cli/proma.mjs" hook session-start`: each harness fills in its own variable and the shell blanks the other. Verified in Claude; simulated for Gemini on PowerShell and bash. Antigravity uses root `hooks.json` with `./cli/proma.mjs … --format agy`. The hook is never load-bearing. |
| D9 | Appending to the Progress Log conflicts across branches | `proma/LOG.md` is append-only, and `.gitattributes` sets `proma/LOG.md merge=union`. |
| D10 | Skill naming: `name` must equal the folder name, so Claude and Antigravity show `/proma:proma-task` | Default: 8 `proma-*` skills (one shape everywhere; standalone installs avoid a generic `task` name clash). Optional Claude/Grok `commands/*.md` aliases (`/proma:task`) are deferred; ⚠ the user can override. ✅ Spike confirms it: agy, Gemini, pi and `npx skills` expose bare names, so the prefix is needed. |
| D11 | npm `proma` is taken (unrelated, 2022) | Publish as **`proma-cli`** with bin `proma`. The block references `proma …` or `npx -y proma-cli …`. |
| D12 | Real v1 data is private (two local projects) | ⚠ Never commit real project data as fixtures in this public repo. Use synthetic fixtures that model their shapes. Real projects are migrated only on local copies through an env-var path that is gitignored. |
| D13 | Tick cadence and thresholds diverge from KEEL | Keep ProMa's values: daily tick, inbox staleness 🟡 3d / 🔴 7d, EPIC/TASK naming. PROTOCOL.md gets an appendix, "Divergence from KEEL". Quill's KEEL.md is untouched (see brainstorm: Key Decisions). |

## Technical Approach

### Repository layout (target)

```
proma/                                   # repo root, one repo with no build step
├── .claude-plugin/{plugin.json,marketplace.json}   # Claude; Grok + DeepSeek-TUI install this too
├── .codex-plugin/plugin.json            # Codex. NO root plugin.json: it disables Codex hooks and overrides Claude's manifest in Grok
├── .antigravity-plugin/plugin.json      # Antigravity CLI/App/IDE
├── gemini-extension.json                # Gemini CLI  (contextFileName: context/PROMA.md)
├── package.json                         # npm "proma-cli", bin "proma", "pi" key, files whitelist
├── hooks/hooks.json                     # Claude-format SessionStart (Claude/Codex/Grok/Gemini ext)
├── hooks.json                           # Antigravity flat format (--format agy)
├── context/PROMA.md                     # ≤10-line "ProMa is installed" context
├── rules/AGENTS.md                      # agy plugin rule = byte-identical copy of context/PROMA.md
├── skills/proma-{init,boot,task,epic,inbox,adr,tick,status}/SKILL.md
├── spec/PROTOCOL.md                     # normative 2.0 spec (vendored into projects)
├── spec/agents-block.md                 # the PROMA:START..END block
├── spec/templates/{STATE,ROADMAP,BACKLOG,INBOX,LOG,EXTENSIONS}.md, ADR.md
├── cli/proma.mjs                        # entry/arg parsing only
├── cli/lib/{frontmatter,records,spec,ids,check,render,tick,hook,init,inject,
│            gemini-settings,migrate,finalize,upgrade,uninstall,fsx,git}.mjs
├── test/unit/*.test.mjs                 # node:test, zero deps
├── test/fixtures/{v2-valid,v2-invalid/*,v1-clean,v1-drifty}/
├── test/conformance/{scenario.md,run.mjs,relay.mjs,async.mjs}
├── docs/{brainstorms,plans,MIGRATION.md,conformance.md,spike-results.md}
├── AGENTS.md                            # this repo's own dev instructions (not a PROMA block)
├── CHANGELOG.md  LICENSE  .gitignore  .gitattributes
```

### PROTOCOL 2.0 essentials (finalized in Phase 2)

**Record format.** Used for tasks, epics, inbox items and ADR headers. It parses with a simple line grammar and reads well as markdown:

```markdown
### TASK-014 — Add login rate limit
- status: open
- epic: EPIC-02
- priority: high
- blocked_by: none
- opened: 2026-11-30
- note: optional free text (migration puts leftover v1 status prose here)
```

**Files are flat lists of records, with no status sections.** Status lives only in the field, and the views group by status. This removes the whole class of bugs where a record's section disagrees with its status (a problem seen in a real v1 project).

**STATE.md** has machine fields in a minimal frontmatter (scalar `key: value` only) and a human body:

```markdown
---
protocol: 2.0
project: Acme
current_epic: EPIC-02
current_task: TASK-014
task_started: 2026-12-02
last_tick: 2026-12-02
tick_count: 12
last_agent: codex/gpt-5.5
---
# STATE — Acme
## Flags
## Handoff
- agent: codex/gpt-5.5
- task: TASK-014
- state: clean            # clean | mid-edit
- next: wire limiter into /login handler
- uncommitted: none
```

**Enums**
- Task status: `open | in_progress | blocked | done | cancelled`.
- Priority: `critical | high | normal | low`.
- Epic status: `open | pending_closure | closed`.
- Inbox status: `open | answered | resolved`. Inbox gate: `decision | review | signoff | resource | methodology | info`.
- ADR status: `proposed | accepted | rejected | superseded`.
- Flag: `none | yellow | red`. Views render these as 🟡/🔴; the data uses text.

**`blocked_by`** takes comma-separated `TASK-`/`IN-` IDs or `none`. `EPIC-` references are an error: point at the epic's gate task instead. This captures the known gotcha that epic-level blocks have no auto-unblock.

**IDs**
- Final IDs: `EPIC-\d{2,}`, `TASK-\d{3,}`, `IN-\d{3,}`, `ADR-\d{3,}`.
- Provisional IDs (async agents only): `TASK-<slug>-<n>`, where `slug = [a-z][a-z0-9]{0,11}` comes from the branch name.
- Minting is the maximum final ID across live files and `archive/`, plus 1. The ID is minted in the same edit that creates the record.
- Uniqueness is permanent. Never reuse an ID.

**Inbox answer.** `#### Answer` holds the canonical placeholder `<!-- answer below this line -->`. Any non-whitespace text after it counts as an answer. Boot sets the item to `answered` and applies it (unblocks dependents). Tick sets it to `resolved` and archives it. Migration recognizes both v1 placeholders.

**LOG.md** is append-only, one line per event: `- 2026-12-02 [codex/gpt-5.5] TASK-014 closed — limiter merged`. It uses a union merge, and replaces the v1 Progress Log that lived in STATE.

**EXTENSIONS.md** is a project-owned registry of custom prefixes and files, e.g. a custom `EXP` prefix and an `experiments/` folder. `check` accepts registered prefixes and only warns on unknown ones. PROTOCOL.md itself is never edited per project, because `upgrade` overwrites it.

**Budgets.** These are `check` warnings:
- STATE.md over 8 KB.
- The block starting after 20 KiB of AGENTS.md. Codex caps project docs at 32 KiB.
- A skill over 150 lines.

**Tick (daily, mostly mechanical, so it is a CLI command):**
- Archive done, cancelled and resolved items that closed ≥7 days ago into `archive/YYYY-MM.md`.
- Flag open IN items at ≥3 days as yellow and ≥7 days as red.
- Flag `in_progress` tasks with no LOG mention for ≥7 days.
- Run self-heal (recreate missing files from templates).
- Re-render the views, bump `tick_count` and `last_tick`, and print a summary.
- The "decisions needing an ADR" scan stays a judgment step in the skill.

**Async mode** (an agent with no human in the loop, e.g. Jules, CI or `codex exec`):
- Work on the task branch only, and never commit to the default branch.
- Use provisional IDs.
- Never block waiting for INBOX answers; file IN items with provisional IDs and list them in the PR body.
- Put the STATE and Handoff summary in the PR body.
- The tick is lazy: run it only if overdue and only when the agent is touching `proma/` anyway.

**Hygiene.** A one-line rule: no secrets or credentials in Handoff, LOG or PR bodies.

### Instruction block (`spec/agents-block.md`, draft, ≤20 lines)

```markdown
<!-- PROMA:START v2 -->
## ProMa — project management (protocol 2.0)
Work in this repo is tracked in `proma/` (pure markdown). Read `proma/PROTOCOL.md` before editing anything in `proma/`.
**Every session, before other work:**
1. Run `date`, then read `proma/STATE.md`. If `last_tick` is before today, run the tick (`proma tick`, or PROTOCOL §Tick by hand).
2. Read `## Handoff` and apply answered items in `proma/INBOX.md` (PROTOCOL §Boot).
3. Pick the highest-priority task with `status: open` and `blocked_by: none`.
**Rules:** no task without an epic · 3 failed attempts → write an ADR · cut scope before slipping · batch questions to the human via INBOX · keep views in sync (`proma render`) · update `## Handoff` + `last_agent` at every checkpoint.
**Git:** never commit without the human's OK in this session; add a `Proma-Agent: <harness>/<model>` trailer.
**Unattended** (no human in the loop)? Task branch only, provisional IDs, state summary in the PR body (PROTOCOL §Async).
**Tools:** `proma <cmd>` or `npx -y proma-cli <cmd>` if available; otherwise follow PROTOCOL by hand.
If `proma/` does not exist, do nothing unless the user asks to set up ProMa.
<!-- PROMA:END -->
```

**Injection rules.**
- `inject.mjs` detects both `<!-- PROMA:START -->` (v1) and `<!-- PROMA:START v2 -->`.
- If a block exists, it is replaced in place. If not, the block goes at the top of AGENTS.md, after a leading `# H1` if there is one.
- A `.bak` copy of the file is written first.
- If the existing block was hand-edited (its hash differs from every shipped version), `inject.mjs` writes `AGENTS.md.proma-new` and prints a diff instead of overwriting.
- In CLAUDE.md, a v1 block is replaced by `@AGENTS.md`. Any user prose is kept, and `@AGENTS.md` is never added twice.

### CLI surface (`proma-cli`, Node ≥18, ESM, zero runtime dependencies)

| Command | Behavior |
|---|---|
| `proma init [name] [desc] [--agent <id>] [--claude] [--gemini] [--gemini-md] [--pre-commit] [--force] [--nested]` | Scaffolds `proma/` from the templates and copies in PROTOCOL.md. Writes the block, the CLAUDE.md stub, Gemini settings (D2) and `.gitattributes`. Installs the pre-commit hook with `--pre-commit`, only if none exists. Lists every file touched. |
| `proma check [--strict] [--json]` | Schema, enums, ID format and uniqueness (live and archive), reference resolution, legal transitions, no `EPIC-` in `blocked_by`, provisional IDs on the default branch, budgets, protocol-version skew, view freshness. Exit 1 on errors; warnings don't fail without `--strict`. Messages give `file:line`. |
| `proma next-id <TASK\|EPIC\|IN\|ADR>` | Prints the next final ID. |
| `proma render [--check]` | Regenerates `TODO.md` and `PROGRESS.md` deterministically. |
| `proma tick [--force] [--dry-run]` | The mechanical tick (above). Prints a summary for the agent. Never commits. |
| `proma tick-status` | Exit 0 if fresh, 1 if overdue, with a one-line message. |
| `proma hook session-start [--format claude\|gemini\|agy\|text]` | Hook entry. Explicit format, never env-sniffed (Claude env vars leak into Codex): the default `claude` = `hookSpecificOutput.additionalContext` (Claude/Codex/Gemini); `agy` = `injectSteps`. Never fails: always exit 0, no network, errors go to stderr, under 300 ms. |
| `proma finalize-ids [--dry-run]` | Provisional IDs become final IDs, and every reference across `proma/` is rewritten, including ADR filenames. |
| `proma migrate [--dry-run \| --write]` | v1 to v2 (Phase 4). |
| `proma upgrade` | Re-copies PROTOCOL.md and refreshes the block. Refuses if the project's protocol major is newer than the CLI's. |
| `proma uninstall [--purge]` | Removes the block, the CLAUDE.md stub, the Gemini settings entry and `proma/PROTOCOL.md`, and keeps state. `--purge` also deletes `proma/` after confirmation. |

**Write safety.**
- Every write command computes all new file contents in memory first. Then it writes temp files and renames them over the originals.
- If a rename fails, it reports which files changed and points to the `.bak` copies.
- Output is LF. Input tolerates CRLF and BOM, and existing line endings are never silently rewritten.

### Hook design

`hooks/hooks.json` uses the Claude matcher-group schema (Phase 1 confirms the plugin-root variable and that Gemini and Codex accept it):

```json
{ "hooks": { "SessionStart": [ { "hooks": [
  { "type": "command", "command": "node \"${CLAUDE_PLUGIN_ROOT}/cli/proma.mjs\" hook session-start", "timeout": 10 }
] } ] } }
```

Root `hooks.json` is for Antigravity: a flat SessionStart list whose output is `injectSteps`:

```json
{ "proma": { "enabled": true, "SessionStart": [
  { "type": "command", "command": "node ./cli/proma.mjs hook session-start --format agy", "timeout": 10 } ] } }
```

### Manifests (minimal; exact fields confirmed in Phase 1)

- `gemini-extension.json`:
  ```json
  {"name":"proma","version":"2.0.0","description":"ProMa project-management protocol","contextFileName":"context/PROMA.md"}
  ```
- `.antigravity-plugin/plugin.json`:
  ```json
  {"name":"proma","displayName":"ProMa","version":"2.0.0","description":"ProMa project-management protocol"}
  ```
- `package.json`:
  - `"name":"proma-cli"`, `"bin":{"proma":"cli/proma.mjs"}`, `"engines":{"node":">=18"}`.
  - A `"pi"` key listing `skills/`.
  - A `"files"` whitelist: `cli`, `spec`, `skills`, `context`.
- `.claude-plugin/plugin.json`: bump to 2.0.0, and add `marketplace.json`, which Codex also accepts as legacy.

### Implementation Phases

Phases 1 and 2 run in parallel. Within Phase 3, the lib modules are independent, so they can be split across parallel workers once the record and frontmatter parsers land.

#### Phase 0 — v1.0.1 hotfix and hygiene
This protects the two live v1 projects now; 2.0 is weeks away.
- [x] `hooks/hooks.json`: switch to the matcher-group schema and `${CLAUDE_PLUGIN_ROOT}`.
- [x] `hooks/tick-check.js`: emit `hookSpecificOutput.additionalContext`.
- [x] `skills/inbox/SKILL.md` and `skills/boot/SKILL.md`: unify on one placeholder.
- [x] `skills/tick/SKILL.md`: archive `answered` as well as `resolved`.
- [x] `README.md`: remove the unimplemented `claude @proma` claim and fix the sentinel case.
- [x] Add `LICENSE` (MIT) and `.gitignore` (`.playwright-mcp/`), and delete the stray `.playwright-mcp/` artifact.
- [ ] (local commits done on `fix/v1.0.1`; merge, tags and push are waiting for the user) Commit, tag `v1.0.0` on `4759841` and `v1.0.1` on the fix, and push. ⚠ This is public, so ask the user first.
- **Exit:** `claude --debug` shows the hook firing, and its context appears in a session with an overdue `last_tick`.

#### Phase 1 — Packaging and contract spike, parallel with Phase 2
Branch `spike/packaging`: all the manifests, one `proma-hello` skill, and a SessionStart hook that prints context.
- [x] Install via each harness's native path:
  - Claude: `--plugin-dir` and marketplace.
  - Codex: `codex plugin marketplace add`.
  - Grok: `grok plugin install --trust`.
  - pi: `pi install git:`.
  - agy: `agy plugin install <url>` plus `agy plugin validate` (strict always warns about Claude's `hooks/hooks.json`).
  - Gemini CLI: `gemini extensions install`, after upgrading from 0.37.1.
  - Skills installer: `npx skills add`.
- [x] Record the results in `docs/spike-results.md`:
  - Whether the manifests coexist, and whether agy confuses a root `plugin.json` with Codex's.
  - The plugin-root variable each harness expands in hooks.
  - Which hook output JSON each harness accepts.
  - The skill invocation names.
  - The headless flags needed for conformance: `claude -p`, `codex exec`, `grok -p`, pi, agy.
- **Exit:** decisions on D8 (hook command form) and the Codex manifest location. **Kill rule:** if a manifest can't coexist, drop it and rely on that harness's skills directory plus the AGENTS.md block.

#### Phase 2 — PROTOCOL 2.0 spec, templates and fixtures
- [x] `spec/PROTOCOL.md`. Sections: Files · Record grammar · Enums · IDs (final and provisional) · Boot · Tick · Inbox answers · Async mode · Handoff and attribution · Extensions · Budgets · Hygiene · Divergence from KEEL (D13).
- [x] `spec/templates/*.md` (written to the record format above) and `spec/agents-block.md`.
- [x] Fixtures:
  - `test/fixtures/v2-valid/`.
  - `test/fixtures/v2-invalid/<rule>/`, one directory per check rule.
  - `v1-clean/`, synthetic, modelled on a clean real v1 project.
  - `v1-drifty/`, synthetic, modelled on a drifted real v1 project: free-text statuses, done tasks in Active, duplicate STATE keys, `**Answer:**` inline, custom `EXP` prefix, CRLF, emoji flags.
- **Exit:** every PROTOCOL rule maps to at least one invalid fixture. Self-review against the brainstorm's Key Decisions.

#### Phase 3 — CLI core, test-first
- [x] `cli/lib/frontmatter.mjs` and `records.mjs`: parse and serialize with round-trip stability.
- [x] `cli/lib/spec.mjs`: enums and regexes as the single source, shared with check and render.
- [x] `ids.mjs` (next-id, provisional detection) and `check.mjs` (all rules, `file:line` errors).
- [x] `render.mjs` (deterministic views), `tick.mjs`, `hook.mjs` (explicit format, never fails), `fsx.mjs` (atomic write set, `.bak`, line endings) and `git.mjs` (porcelain status, default-branch detection).
- [x] `init.mjs`, `inject.mjs` (block injection rules) and `gemini-settings.mjs` (D2 merge), plus `upgrade.mjs` and `uninstall.mjs`.
- [x] `cli/proma.mjs`: argument parsing, help, exit codes.
- [x] CI with GitHub Actions: `node --test --experimental-test-coverage` on a Windows, Ubuntu and macOS matrix with Node 18, 20 and 22, plus `proma check` against the fixtures.
- **Exit:** ≥80% line coverage on `cli/lib`, every file ≤400 lines, zero entries in `dependencies`.
- ✅ **Result (2026-12-02):** 460 tests, ~99.9% line coverage, zero dependencies. A fresh `init` and a `tick` both pass `check --strict`. Also added: the `render` command and the command dispatcher.
- [x] Follow-up: the `.bak` copies that `init`/`upgrade` left next to user files (e.g. `AGENTS.md.bak`) now go into `proma/.backup/<timestamp>/`, which `init` adds to `.gitignore`.

#### Phase 4 — `migrate` and `finalize-ids`
- [x] `migrate --dry-run` writes `proma/MIGRATION-REPORT.md`: every transform and every unparseable value.
- [x] `migrate --write` copies `proma/` to `proma/.v1-backup-<date>/` and then normalizes:
  - The first status token becomes the enum value and the rest goes to `note:`.
  - Status wins over section.
  - Field names are renamed (`Date opened`/`Opened` → `opened`, `started` → `task_started`, `stale: true` → `flag`).
  - `**Answer:**` moves into `#### Answer`.
  - Pipe-separated `Blocking` values are split.
  - The Progress Log and long STATE sections move to `LOG.md`.
  - Duplicate STATE keys: the last one wins and earlier ones are logged.
  - Custom prefixes go to `EXTENSIONS.md`.
  - Unparseable values go verbatim under `## Unmigrated`.
  - PROTOCOL.md is copied in, `protocol: 2.0` is set, and the CLAUDE.md block moves to AGENTS.md.
  - Then it runs `check`.
- [x] Migration is idempotent per `protocol:` value. A second run is a no-op.
- [x] `finalize-ids`: maps provisional IDs to final ones in creation order, rewrites references, and renames ADR files.
- [x] A local-only test runs against **copies** of the real projects through `PROMA_REAL_FIXTURES=<dir>` (D12), and is skipped in CI.
- **Exit:**
  - The `v1-drifty` and `v1-clean` fixtures migrate to `check`-clean output, with every value kept in a field, `note:` or `## Unmigrated`.
  - Local runs on copies of both real v1 projects succeed with no data loss (diff reviewed by the user).

- ✅ **Result (2026-12-02):** `migrate` (lossless property test, mutation-tested with ~1,000 runs, 5 data-loss bugs fixed) and `finalize-ids` are merged. Real-project copies after the merge: the clean project: check `ok`; the drifted project: `0 errors, 3 warnings` (unmigrated content); both tick cleanly afterwards. The code-review and security-review findings are fixed (`fix-write`, `fix-parse`).

#### Phase 5 — Skills and context rewrite
- [x] `skills/<x>` becomes `skills/proma-<x>`, with `name:` matching the folder and a neutral `description:`. There is no `$ARGUMENTS` ("the user's request") and no Claude-only frontmatter.
- [x] Each skill:
  - Cites PROTOCOL sections and never re-describes formats.
  - Is CLI-first (`proma` → `npx -y proma-cli` → manual fallback).
  - Is ≤150 lines.
- [x] `proma-boot` covers D5 (git check first), Handoff consumption, and a `mid-edit` relay guard (ask before resuming another agent's unfinished task).
- [x] `proma-tick` calls `proma tick`, then does the judgment step (ADR candidates).
- [x] `proma-status` drops the `project:` read (bug) and uses frontmatter. The HTML dashboard stays optional.
- [x] `context/PROMA.md` and `rules/AGENTS.md`, with a unit test asserting they are byte-identical.
- **Exit:** a grep for `$ARGUMENTS`, `CLAUDE_PLUGIN_ROOT` and `CLAUDE.md` in `skills/` returns nothing, except the deliberate mentions of the CLAUDE.md stub in `proma-init`.

#### Phase 6 — Packaging
- [x] Write the final manifests per the spike results, plus `package.json` (`files`, `bin`, `pi`), both hook files and `.claude-plugin/marketplace.json`.
- [x] A CI job lints the manifests: JSON parses, versions are in sync across all 5 manifests, and a script asserts the versions match.
- [x] A local script, `scripts/validate-agy.mjs`, runs `agy plugin validate`, non-strict (agy is not on CI runners).
- **Exit:** a clean install in all six Tier 1/2 harnesses from a local path, and `/proma-init` (or its namespaced form) runs in each.

#### Phase 7 — Conformance, relay and async tests
- [ ] `test/conformance/scenario.md`, a scripted 8-step session: init → epic → 2 tasks → file IN → scripted human answer → boot consumes → close task → tick.
- [ ] `run.mjs` drives each harness headlessly with the Phase 1 flags. It asserts with `proma check --json` plus state assertions.
- [ ] Relay with `relay.mjs`. Steps 1–4 run on harness A and steps 5–8 on harness B. Pairs: Claude→Codex, Codex→Claude, Claude→agy, Grok→pi. Assertions:
  - `last_agent` is set.
  - The Handoff is consumed.
  - Trailers are present.
- [ ] Async with `async.mjs`. Run `codex exec` with an "unattended" prompt on a branch while a local script mints `TASK-<n>` on the default branch. Then merge and run `finalize-ids`. Assertions:
  - The agent made no commit on the default branch.
  - The agent used provisional IDs.
  - `check` is clean after finalizing.
- [ ] Three runs per row. Publish pass rates in `docs/conformance.md`. Add one weak-model row: DeepSeek through OpenCode or pi. Run Jules manually once on a test repo.
- [ ] Runs cost money, so trigger them manually or nightly and never on every PR.
- **Exit:**
  - Tier 1 (Claude, Codex, Grok, pi, agy): ≥2 of 3 passes each.
  - All relay pairs pass at least once.
  - The async test passes.

#### Phase 8 — Docs, real migrations and release
- [ ] `README.md` rewrite. A per-harness install matrix (7 install paths), the degradation ladder and the interop/async section.
- [ ] Write `docs/MIGRATION.md` and `CHANGELOG.md`, and this repo's own `AGENTS.md` (dev instructions).
- [ ] With the user: migrate both real v1 projects (`--dry-run`, review, then `--write`, then ask before committing).
- [ ] ⚠ Outward-facing, confirm each step with the user:
  - `npm publish` (proma-cli).
  - Tag `v2.0.0`, push, and create the GitHub Release.
  - Update proma-site.
  - Optionally submit to the Gemini extension gallery and the Antigravity partners catalog.


## Alternative Approaches Considered

See the brainstorm's "Why This Approach":
- **B, pure instructions.** Kept as the zero-install tier. Rejected as the whole product because nothing enforces the format.
- **C, the CLI as the only writer.** Rejected: hard dependency, a permission prompt per command, and it fights hand-editing.
- **D, an MCP server as the kernel.** Rejected: per-harness configuration and context cost, with no reach gain.

Also rejected during planning:
- **Keeping status sections in BACKLOG and INBOX.** They are the root cause of the drift seen in real v1 projects.
- **Lock files for concurrency.** They go stale when sessions crash. Provisional IDs do the job without locks.
- **A separate GEMINI.md per project.** It double-loads in Antigravity.

## System-Wide Impact

### Interaction graph
1. The session starts.
2. If the harness has hooks, `proma hook session-start` reads `STATE.md` frontmatter and emits harness-specific context: tick overdue, current task, open IN count.
3. The agent reads the AGENTS.md block, then `proma/PROTOCOL.md`.
4. Boot runs the git porcelain check (D5), consumes the Handoff, and sets answered IN items to `answered`, which unblocks dependents in BACKLOG.
5. If the tick is overdue, `proma tick` rewrites BACKLOG, INBOX, `archive/`, STATE and LOG, then calls `render` for TODO and PROGRESS.
6. Work happens.
7. At the checkpoint the agent updates the Handoff and `last_agent`, then appends to LOG.
8. The agent asks to commit. On commit, the pre-commit hook runs `proma check`, which blocks on errors.

### Error and failure propagation
- **Hook:** it swallows every error to stderr and exits 0. A ProMa failure can never block a session.
- **CLI write commands:** they parse all inputs first. Any parse error aborts before writing and gives `file:line`.
- **`check`:** errors exit 1 and warnings exit 0.
- **Pre-commit:** it is the only enforcing point, and it is opt-in.
- **`migrate`:** it never writes without a backup directory, and it aborts if the backup fails.

### State lifecycle risks
- **Partial tick or migrate write:** the atomic write set plus `.bak` copies, with restore steps printed.
- **Unfinalized provisional IDs on the default branch:** a `check` warning, and an error in `--strict`/CI.
- **A stale vendored PROTOCOL.md:** a skew warning, fixed by `upgrade`.
- **A hand-edited block:** never overwritten; a `.proma-new` file is written instead.
- **An abandoned `mid-edit` Handoff:** the boot guard asks the human.

### API surface parity
Each operation exists as a skill (prose), a CLI command (code) and a manual PROTOCOL section. Drift is prevented in three ways:
- Skills cite PROTOCOL instead of restating formats.
- The CLI's `spec.mjs` is the only code copy of the enums and regexes, and a test asserts they match the tables in PROTOCOL.md.
- Fixtures pin the expected outputs.

### Integration test scenarios
1. **Relay mid-task.** Claude leaves `state: mid-edit` on TASK-014, and Codex boots. Expected: Codex asks before resuming, and on approval continues and sets `last_agent`.
2. **Async collision.** A Jules-style branch creates `TASK-feat-1`, `TASK-feat-2` and `IN-feat-1`, while main mints TASK-042. Expected: the merge succeeds (LOG union), `finalize-ids` gives 043, 044 and the next IN number, references are rewritten, and `check` is clean.
3. **Hand-edited CRLF answer.** A human answers IN-007 in Notepad (CRLF). Expected: agy boot detects the answer, unblocks TASK-019, and CRLF is preserved in INBOX.md.
4. **Drifty migration then boot.** The `v1-drifty` fixture is migrated and `check` is clean. Grok boots and picks the correct task, and no data is lost (every v1 value is findable).
5. **Crowded AGENTS.md.** AGENTS.md is 30 KB of user content, and CLAUDE.md has prose plus a v1 block. Expected after `init`/`upgrade`:
   - The block is at the top of AGENTS.md, with a `.bak` written.
   - CLAUDE.md keeps its prose plus `@AGENTS.md`.
   - A budget warning is printed.

## Acceptance Criteria

### Functional
- [ ] `proma init` in an empty repo produces a `check`-clean `proma/`, the AGENTS.md block, the CLAUDE.md stub and `.gitattributes`, and lists every file touched.
- [ ] Each Tier 1 harness (Claude, Codex, Grok, pi, agy) installs ProMa natively and completes the conformance scenario at least 2 times in 3.
- [ ] Gemini CLI and Jules complete the scenario at least once. Jules is driven by AGENTS.md only.
- [ ] All relay pairs pass. The async test passes, with no default-branch commit and provisional IDs finalized cleanly.
- [ ] `migrate` brings both real v1 projects (as local copies) to `check`-clean with zero value loss.
- [ ] Every Phase 0 bug and every brainstorm "Fix First" item is fixed and has a regression test or fixture.
- [ ] `uninstall` restores the instruction files to their state before init, apart from user edits.

### Non-functional
- [ ] Zero runtime dependencies. Node ≥18. Passes on Windows, macOS and Linux.
- [ ] The hook completes in under 300 ms locally, never uses the network and never exits non-zero.
- [ ] The block is ≤20 lines and ≤1.5 KB. Each skill is ≤150 lines. Each source file is ≤400 lines and each function ≤50 lines.
- [ ] No secrets in fixtures. No real project data committed (D12).

### Quality gates
- [ ] ≥80% line coverage on `cli/lib` through `node --test`, written test-first.
- [ ] Code review (code-reviewer agent) and a security review covering file writes, path confinement to the repo root, the hook running at session start, and the absence of eval or network in the hook.
- [ ] `docs/conformance.md` published with dated pass rates.

## Success Metrics
- **Reach:** 7 documented native install paths, each verified (Claude, Codex, Grok, pi, agy, Gemini CLI, skills installer), plus Jules and Aider through AGENTS.md only.
- **Interop:** the relay pass rate across 4 harness pairs is at least 2 in 3.
- **Integrity:** `check` stays clean after 10 consecutive mixed-agent sessions on a dogfood project.
- **Adoption signal after launch:** GitHub stars, npm downloads of `proma-cli`, and gallery installs, if submitted.

## Dependencies & Prerequisites
- Local harnesses: claude, codex, grok, pi, agy (1.5.15) and gemini. Upgrade gemini from 0.37.1 to 0.72+.
- Node ≥18 locally and in CI. GitHub Actions on dpraj007/proma.
- An npm account that can publish `proma-cli`.
- A Jules account plus a throwaway test repo for the manual async run.
- The user, for the Phase 8 real migrations and all outward-facing steps.

## Risk Analysis & Mitigation

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Borrowed compatibility changes (Grok or Codex stop reading the Claude formats) | Med | Med | The AGENTS.md block and `.agents/skills` fallback always work. Manifests are disposable. |
| Plugin-root variables differ, so the hook can't find the CLI | High | Low | Phase 1 spike. `npx -y proma-cli` fallback. The hook is never load-bearing. |
| Manifests collide (root `plugin.json` read by both Codex and agy) | Med | Med | Phase 1 spike. `.codex-plugin/` legacy path as fallback. |
| Weak models skip procedure steps | High | Med | Short block and skills, the mechanical work in the CLI, `check` in pre-commit, and a weak-model conformance row. |
| `migrate` loses real project data | Med | High | Dry-run report, backup directory, `## Unmigrated` catch-all, and user-reviewed diffs on copies first. |
| Hook trust prompts (`/hooks` in Codex, `--trust` in Grok) confuse users | Med | Low | Documented in the README install matrix. The tick still works through the block. |
| Gemini CLI's user base shrinks | High | Low | Tier 2. Antigravity is the Google Tier 1 target. |
| Conformance runs cost money and are flaky | Med | Low | Manual or nightly runs, 3 runs per row, pass rates instead of pass/fail. |
| Real private data leaks into the public repo | Low | High | D12: synthetic fixtures, gitignored real-fixture path, review before publishing. |

## Future Considerations
- Optional `commands/*.md` aliases (`/proma:task`) for Claude and Grok, if the `/proma:proma-task` naming bothers users (D10).
- Hook adapters for Cursor and Copilot (`.cursor/hooks.json`, `.github/hooks`), plus a pi TypeScript extension. Deferred as YAGNI.
- A thin MCP server wrapping the CLI, if there is demand.
- Upstreaming lessons to KEEL in Quill, as a separate effort.
- Dogfooding: track this plan's phases in a `proma/` folder inside the proma repo itself.

## Documentation Plan
- `README.md`: install matrix, degradation ladder, interop and async, and the honest limits of each tier.
- `spec/PROTOCOL.md`: normative, with a KEEL divergence appendix.
- `docs/MIGRATION.md`: v1 to v2 steps, the report format, and how to restore from backup.
- `docs/conformance.md`: harness × date × pass rate.
- `docs/spike-results.md`: the per-harness contract findings.
- `CHANGELOG.md`. Update proma-site.

## Sources & References

### Origin
- **Brainstorm:** [docs/brainstorms/2026-12-02-harness-agnostic-brainstorm.md](../brainstorms/2026-12-02-harness-agnostic-brainstorm.md). Key decisions carried forward:
  - Approach A, the hybrid kernel and adapters.
  - An optional Node CLI, and a breaking 2.0 with `migrate`.
  - AGENTS.md is canonical, ProMa writes it automatically, and commits require approval.
  - Google tools are in scope, with Antigravity at Tier 1 and an async-mode rule for Jules.

### Internal references
- v1 skills: `skills/{init,boot,task,epic,inbox,adr,tick,status}/SKILL.md`. The boot injection logic is in `skills/boot/SKILL.md`, steps 3 and 86–179.
- v1 hook: `hooks/hooks.json`, `hooks/tick-check.js`.
- KEEL origin: `../Quill/KEEL.md`, §1.5.6 (weekly tick, 7/21-day staleness).
- Real v1 data shapes (read-only, private): two local projects, kept out of this repo.

### External references (researched 2026-12-02)
- Codex: AGENTS.md https://learn.chatgpt.com/docs/agent-configuration/agents-md · Skills https://learn.chatgpt.com/docs/build-skills · Hooks https://learn.chatgpt.com/docs/hooks · Plugins https://developers.openai.com/codex/plugins/build
- Grok Build: https://docs.x.ai/build/overview · Skills https://docs.grok.com/build/agents-window/skills
- pi: Skills https://raw.githubusercontent.com/badlogic/pi-mono/main/packages/coding-agent/docs/skills.md · Packages https://raw.githubusercontent.com/badlogic/pi-mono/main/packages/coding-agent/docs/packages.md
- Gemini CLI: Configuration https://geminicli.com/docs/reference/configuration/ · Skills https://geminicli.com/docs/cli/skills/ · Hooks https://geminicli.com/docs/hooks/reference/ · Extensions https://geminicli.com/docs/extensions/reference/ · Transition to Antigravity https://developers.googleblog.com/en/an-important-update-transitioning-gemini-cli-to-antigravity-cli/
- Antigravity: Rules https://antigravity.google/docs/rules · Skills https://antigravity.google/docs/skills · Hooks https://antigravity.google/docs/hooks · Plugins https://antigravity.google/docs/build-plugins/
- Jules: https://jules.google/docs/ · Environment https://jules.google/docs/environment/ · API https://jules.google/docs/api/reference/
- OpenCode: https://opencode.ai/docs/skills/ · Copilot: https://docs.github.com/en/copilot/concepts/agents/about-agent-skills

### Open questions for the user
1. **D10 skill naming.** Accept `/proma:proma-task` on Claude and Antigravity, or add `commands/` aliases now?
2. **D3 provisional IDs.** Accept `TASK-<slug>-<n>` plus `finalize-ids` for async agents?
3. **Phase 0 tags.** OK to push `v1.0.0` and `v1.0.1` tags and the hotfix to the public repo?
4. **Dogfooding.** Track this plan inside a `proma/` folder in the repo?
