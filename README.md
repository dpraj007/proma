# ProMa

**Project management in plain markdown, for any coding agent.**

ProMa keeps a project's plan, task queue, open questions and decisions in a `proma/` folder. That folder is the source of truth. Any agent in any harness can read it, do some work and leave a handoff, and the next agent (or the same one tomorrow) picks up where it stopped. Everything is plain markdown in git, so it diffs, merges and reviews like code. A human stays in the loop through the inbox: agents ask, the human answers by editing a file.

ProMa 2.0 is a protocol (`spec/PROTOCOL.md`), an optional zero-dependency Node CLI (`proma-cli`, command `proma`), and install packaging for many harnesses. It descends from the KEEL protocol. Upgrading from the v1 Claude Code plugin? See [Upgrading from v1](#upgrading-from-v1).

---

## Quick start

```bash
npx -y proma-cli init "My project" "what it is for"
# or install once and get a global `proma`:
npm i -g proma-cli
proma init "My project" "what it is for"
```

1. `init` creates `proma/`, copies the protocol into `proma/PROTOCOL.md`, adds a short ProMa block to `AGENTS.md`, adds an `@AGENTS.md` line to `CLAUDE.md` when you use Claude Code, and writes the `.gitattributes` line for `LOG.md`.
2. Open `proma/INBOX.md` and answer **IN-001** (project scope and goals). Write your answer under the `<!-- answer below this line -->` line.
3. Start any agent in the project and tell it to boot (for example "run proma-boot", or just start working: the AGENTS.md block tells the agent to boot first).

Node 18 or newer is needed for the CLI. The CLI is optional: every command can be done by hand from `proma/PROTOCOL.md`.

---

## Install matrix

The `proma/` folder and the AGENTS.md block are enough on their own. Installing ProMa into a harness adds the skills (and, where it works, a SessionStart hook). Source: `dpraj007/proma` on GitHub.

| Harness | Install | Skill names | SessionStart hook | Status |
|---|---|---|---|---|
| Claude Code | `claude plugin marketplace add dpraj007/proma`<br>`claude plugin install proma@proma` | `/proma:proma-boot` | Runs | Verified |
| Codex | `codex plugin marketplace add dpraj007/proma`<br>`codex plugin add proma@proma` | `$proma-boot` (listed as `proma:proma-boot`) | Runs after you trust it once with `/hooks` | Verified |
| Grok Build | `grok plugin install dpraj007/proma --trust` | `proma-boot` | **Not yet verified** | Install and skills verified; hook not yet verified |
| Gemini CLI | `gemini extensions install https://github.com/dpraj007/proma --consent`, then `proma init --gemini` in the project | `proma-boot` | **Not yet verified** (the hook file is accepted) | Install verified; hook and project context not yet verified |
| Google Antigravity (`agy`) | `git clone https://github.com/dpraj007/proma`, then `agy plugin install ./proma` | `proma-boot` | **Not yet verified** | Install verified; hook not yet verified |
| pi | `pi install git:github.com/dpraj007/proma` (or `pi install npm:proma-cli`) | `/skill:proma-boot` | None (pi has no shell hooks) | Verified |
| Any Agent Skills harness (`npx skills`) | `npx skills add dpraj007/proma -a <agent>` | `proma-boot` (bare names) | None | Verified |
| Any other agent (AGENTS.md only) | `npx -y proma-cli init ...`, no plugin | none: the agent follows the block and `proma/PROTOCOL.md` | None | Works wherever the agent reads AGENTS.md |

All install paths were tested from a local checkout. The GitHub source forms in the table follow each tool's documented syntax but were not run against the public repo yet.

### Per-harness notes

- **Claude Code.** `proma init` adds `@AGENTS.md` to `CLAUDE.md`, so the block is loaded once and never duplicated.
- **Codex.** The hook is skipped silently until you trust it: run `/hooks` once, and again whenever the hook command changes (an update can change it). Until then the AGENTS.md block still covers the daily tick. Codex stops reading project docs at 32 KiB, so the ProMa block should sit near the top of `AGENTS.md` (`proma check` warns if it starts after 20 KiB).
- **Grok Build.** Install needs `--trust`, and hooks stay inactive until the plugin is trusted. Grok also reads `~/.claude`, so a plugin installed in both Claude Code and Grok may load twice. Whether the hook reaches the model, and whether `AGENTS.md` loads twice when `CLAUDE.md` contains `@AGENTS.md`, are not yet verified (they need a signed-in Grok).
- **Gemini CLI.** Gemini does not read `AGENTS.md` by default. `proma init` writes `.gemini/settings.json` with `context.fileName` set to `["AGENTS.md","GEMINI.md"]` when `.gemini/` exists, or always with `--gemini`; existing settings are merged, never overwritten. Project settings apply only in a trusted workspace; for scripted runs set `GEMINI_CLI_TRUST_WORKSPACE=true`. The extension itself ships only a short "ProMa is installed" context file. `proma init --gemini-md` creates a `GEMINI.md` stub for Gemini Code Assist, which reads `GEMINI.md` and not `AGENTS.md`; do not use it with Antigravity, which reads both files and would load the block twice.
- **Antigravity.** agy reads only the root `hooks.json` (its own flat format). The package ships `.antigravity-plugin/plugin.json` so agy does not auto-convert the Claude or Gemini manifests. Its strict validator warns that `hooks/hooks.json` is never loaded; that is expected. Whether the hook fires, whether its output reaches the model, and whether `AGENTS.md` and `GEMINI.md` load twice are not yet verified (they need an agy sign-in).
- **pi.** Project packages load only after project trust; headless runs need `-a`. pi's default free model often rate-limits (HTTP 429). With no hooks, pi relies on the AGENTS.md block.
- **`npx skills`.** Installs into the project's `.agents/skills/` (use `-g` for user level). Codex and pi both read that folder.
- **Skill names.** Claude Code and Codex prefix plugin skills with `proma:`. The other harnesses show bare names, which is why every skill is called `proma-<name>`.

---

## Degradation ladder

Each tier adds to the one below it. Use as many as your harness supports.

| Tier | What you need | What you get | Limits |
|---|---|---|---|
| 1. Files only | `proma/` with `proma/PROTOCOL.md` | Any agent that can read and write files can follow the protocol if it is told to read `PROTOCOL.md`. Humans can edit everything by hand. | Nothing starts the agent on the protocol. Nothing checks the result. |
| 2. AGENTS.md block | The ~15-line block from `proma init` | The agent boots every session (read STATE, read the Handoff, apply answered inbox items, run the tick if overdue, pick a task), follows six short rules, never commits without your OK, and records its agent id. | It relies on the model following instructions. Weaker models skip steps. Aider does not read AGENTS.md by default. Gemini CLI needs the settings entry above. |
| 3. Skills | A harness install or `npx skills` | Step-by-step procedures for each job (boot, task, epic, inbox, adr, tick, status, init), and slash-command style invocation where the harness supports it. | Skills are still instructions. Without the CLI they mint IDs and edit files by hand. |
| 4. CLI | `proma` or `npx -y proma-cli` | Deterministic work: `check` lints the folder, `render` rebuilds the views, `tick` does the mechanical daily sweep, `next-id` mints IDs, `finalize-ids` and `migrate` do bulk rewrites. `proma init --pre-commit` makes `check` run on every commit. | Needs Node 18+. It writes files but never runs git and never commits. |
| 5. Hook | A harness that runs the SessionStart hook | A session-start summary (current task, flags, handoff, overdue tick) injected before the agent does anything. | Never load-bearing: if the hook does not run, tier 2 already covers it. It is verified on Claude Code and Codex only. |

A git pre-commit hook or CI job running `proma check` enforces the format in every tier, whatever agent wrote the files.

---

## Working across agents

ProMa is built so Claude Code can start a task and Codex (or Grok, pi, agy, a CI bot) can finish it. Agents take turns; there is no locking.

- **Handoff.** `proma/STATE.md` has a `## Handoff` section: `agent`, `task`, `state` (`clean` or `mid-edit`), `next` and `uncommitted`. Every agent rewrites it at each checkpoint and before it stops (PROTOCOL §5).
- **Agent ids.** Written `<harness>/<model>`, for example `claude-code/opus-5.5` or `codex/gpt-5.5`. They go in `last_agent`, the Handoff, LOG lines and the commit trailer `Proma-Agent: <harness>/<model>` (§15). Set `PROMA_AGENT` so the CLI uses your id.
- **Relay guard.** At boot, if the Handoff says `mid-edit`, or `proma/` has uncommitted changes and `last_agent` is not you, the agent tells you what the previous agent left and asks before resuming (§8, step 3). A clean tree from a different agent needs no warning.
- **LOG.md.** An append-only event log, one line per event. `init` sets `proma/LOG.md merge=union` in `.gitattributes`, so two branches that both appended lines merge without conflicts (§14, §16).
- **Commits.** Interactive agents never commit, push or merge without your go-ahead in that session. Hooks, `init`, `tick`, `render`, `migrate` and `upgrade` never commit (§16).

### Unattended agents (CI, cloud agents, `codex exec`)

An agent with no human in the session follows PROTOCOL §17:

- It works and commits on its task branch only, never on the default branch.
- It mints provisional IDs (`proma next-id TASK --provisional` gives `TASK-<slug>-<n>`), so two branches never collide on `TASK-042`. It does not create epics; it files an inbox item proposing one.
- It does not wait on the inbox. It files IN items, lists them in the PR body and moves on.
- It does not edit `STATE.md`. The Handoff and a summary of ProMa changes go in the PR body, and an interactive agent applies them after the merge.
- After the merge, run `proma finalize-ids`. It assigns final numbers, rewrites every reference, renames ADR files and logs each change. Use `--dry-run` first to see the mapping.
- In CI, run `proma check --strict` on the default branch. There a provisional or duplicate ID is an error.

---

## The `proma/` folder

```
AGENTS.md               # holds the ProMa block (PROMA:START ... PROMA:END)
proma/
  PROTOCOL.md           # vendored copy of the spec; do not edit per project
  STATE.md              # current epic and task, flags, Handoff
  ROADMAP.md            # epics (EPIC-NN)
  BACKLOG.md            # tasks (TASK-NNN)
  INBOX.md              # questions for the human (IN-NNN)
  LOG.md                # append-only event log
  EXTENSIONS.md         # project-owned custom ID prefixes
  decisions/            # one ADR-NNN-<slug>.md per decision
  archive/              # finished records, one file per month
  TODO.md  PROGRESS.md  # derived views; regenerated by render and tick
```

Records are flat lists in a simple form (`### TASK-014 — title`, then `- key: value` lines). Status lives only in the `status:` field. The views group by status. Details are in `spec/PROTOCOL.md`.

### Skills

| Skill | What it does |
|---|---|
| `proma-init` | Scaffold `proma/` and the AGENTS.md block in the current project. |
| `proma-boot` | Start a session: read state and Handoff, apply inbox answers, tick if overdue, pick the next task. |
| `proma-task` | Create, list, update and close tasks. |
| `proma-epic` | Create, list, update and close epics, including the human signoff to close one. |
| `proma-inbox` | File, answer and list inbox items. |
| `proma-adr` | Create, list and supersede architecture decision records. |
| `proma-tick` | Run the daily sweep: archive, flag stale items, self-heal, re-render, look for decisions that need an ADR. |
| `proma-status` | Show a status dashboard as Markdown, or optionally an HTML file. |

---

## CLI reference

`proma <command> --help` prints full options. Every command finds the project from the current directory upwards (the nearest `proma/STATE.md`) and accepts `--root <dir>`; `init` never walks up. Results go to stdout; warnings and errors go to stderr.

| Command | What it does | Key flags |
|---|---|---|
| `init [name] [desc]` | Scaffold `proma/`, the AGENTS.md block, `@AGENTS.md` in `CLAUDE.md`, and `.gitattributes`. | `--agent <id>`, `--gemini`, `--gemini-md`, `--claude`, `--pre-commit`, `--force`, `--nested` |
| `check` | Lint `proma/` against the protocol (PROTOCOL §22). | `--strict`, `--json`, `--prev <dir>`, `--branch <name>` |
| `render` | Regenerate `TODO.md` and `PROGRESS.md`. | `--check` (exit 1 if a view is stale) |
| `tick` | Run the mechanical daily tick: archive, flag, self-heal, re-render, bump `last_tick`. Never runs git. | `--force`, `--dry-run`, `--agent <id>` |
| `tick-status` | Say whether the tick is due. | none |
| `next-id <TASK\|EPIC\|IN\|ADR>` | Print the next free ID. | `--provisional` (not for EPIC) |
| `hook session-start` | Harness hook entry point; prints the session-start context. | `--format claude\|agy\|text` |
| `finalize-ids` | Turn provisional IDs into final ones after the merge. | `--dry-run`, `--agent <id>` |
| `migrate` | Upgrade a v1 `proma/` folder to protocol 2.0. | `--dry-run` (default), `--write`, `--agent <id>` |
| `upgrade` | Refresh `proma/PROTOCOL.md` and the AGENTS.md block from this tool. | `--force-eol` |
| `uninstall` | Remove what `init` added; keeps your state files. | `--purge --yes` deletes `proma/` too |

Most commands that rewrite files also take `--force-eol`, which allows rewriting a file with mixed line endings (refused by default).

**Exit codes.** `0` success. `1` the project needs attention: check errors, a stale view, an overdue tick, a refused write, or no project here. `2` usage error or internal error. `tick-status` is the one exception for "no project": it returns `2`, so scripts can tell "overdue" from "not a ProMa project".

```bash
proma tick-status || proma tick     # tick only when it is due
proma check --strict                # in CI
```

---

## Upgrading from v1

v1 was a Claude Code plugin with a `proma/` folder in a different shape. Protocol 2.0 is a breaking change, and `proma migrate` converts a v1 folder without losing data: values that do not map go to `note:` fields or under `## Unmigrated`.

```bash
proma migrate --dry-run     # default; writes only proma/MIGRATION-REPORT.md
# read the report, then:
proma migrate --write       # backs up proma/ to proma/.v1-backup-<date>/ and applies every change
```

`--write` also vendors `PROTOCOL.md`, moves the old ProMa block from `CLAUDE.md` to `AGENTS.md`, re-renders the views and runs `check`. It never commits. Full steps and how to restore from the backup are in [docs/MIGRATION.md](docs/MIGRATION.md). Release notes are in [CHANGELOG.md](CHANGELOG.md).

To move a 2.x project to a newer ProMa release, run `proma upgrade`. It refuses a v1 project and one whose protocol is newer than the tool.

---

## Rules ProMa follows

- **Never commits without your OK.** Interactive agents ask in the current session. `init`, `tick`, `render`, `migrate` and `upgrade` never run git (PROTOCOL §16).
- **No secrets in `proma/`.** No keys, tokens, passwords or personal data in any file, Handoff, LOG line, commit message or PR body. `proma check` scans for common patterns (§20).
- **The human answers the inbox.** An agent files questions and waits; it never answers on your behalf, however old the item is (§10).
- **Every task has an epic.** Three failed attempts at the same problem means an ADR. Cut scope before slipping. Batch questions into one inbox item.
- **Markdown is authoritative.** Views (`TODO.md`, `PROGRESS.md`) are derived. When they disagree with the record files, the record files win.

---

## License

MIT

---

## Credits

Based on the [KEEL protocol](https://github.com/dpraj007/Quill). Reference implementation: **Quill** — an opinionated research PM backbone for Claude Code.
