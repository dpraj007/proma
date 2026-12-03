---
date: 2026-12-02
topic: harness-agnostic
---

# ProMa 2.0 — Harness-Agnostic

## What We're Building
ProMa today is a Claude Code plugin. ProMa 2.0 makes the KEEL-style `proma/` folder work in any coding agent. That covers Codex, Grok Build, pi, OpenCode, Cursor, Copilot and others, with DeepSeek and other models running inside them.

There are two goals, with reach weighted slightly higher:
1. **Reach.** Users of any harness can install ProMa natively.
2. **Interop.** Different agents can take turns on the same project folder, with shared state and attribution.

## Why This Approach
Research done on 2026-12-02 found two near-universal mechanisms. One is `AGENTS.md`, which every surveyed harness except Aider reads. The other is Agent Skills in `.agents/skills/<name>/SKILL.md`, read by 11+ harnesses, which also double as slash commands. Grok installs Claude plugins directly, Codex accepts the Claude marketplace file and Claude-style hooks, and pi installs from git or npm. So a per-harness adapter layer is mostly unnecessary.

Four approaches were considered:
- **A. Hybrid** (chosen): a spec, the AGENTS.md block, skills and an optional CLI.
- **B. Pure instructions:** nothing enforces the format, and interop can't be verified. B survives as A's fallback tier.
- **C. CLI as the only writer:** a hard dependency, and it fights hand-editing.
- **D. MCP server as the kernel:** per-harness config cost and context cost, with no extra reach.

## Key Decisions
- **Kernel = spec + templates.** `spec/PROTOCOL.md` is normative and owns every field, enum, placeholder and transition. It is copied into each project as `proma/PROTOCOL.md`, and STATE.md records `protocol: 2.0`. Skills cite the spec and never re-describe formats, which fixes the drift bugs at the source.
- **Optional zero-dep Node CLI** (approved): `proma init | check | next-id | render | tick-status | migrate`. Markdown stays authoritative and hand-editable. Skills fall back to grep-before-mint when the CLI is absent.
- **Breaking 2.0 + `proma migrate`** (approved): ProMa owns its spec. Quill's KEEL.md is untouched. Reconcile the KEEL divergences deliberately (tick cadence, escalation thresholds, README rules vs. injected rules).
- **Instruction files:**
  - AGENTS.md is canonical and holds a ~15-line block between `PROMA:START` and `PROMA:END`, near the top because of Codex's 32 KiB cap.
  - CLAUDE.md gets an `@AGENTS.md` stub. The block is never duplicated, since Grok reads both files.
  - Gemini CLI: `init` writes `.gemini/settings.json` with `{"context":{"fileName":["AGENTS.md"]}}`. Aider gets a printed `read:` line.
  - Never ship a GEMINI.md, because Antigravity reads both AGENTS.md and GEMINI.md and would double-load.
  - No symlinks (Windows).
- **Autonomy** (approved): `init` and `boot` write AGENTS.md automatically. Commits always ask first.
- **Skills:** move to `skills/proma-*/SKILL.md` with `name:` = folder name. Replace `$ARGUMENTS` with "the user's request". Use no Claude-only frontmatter and no `${CLAUDE_PLUGIN_ROOT}`.
- **Hook:**
  - One output-aware `tick` script. It prints `{"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"…"}}` by default, which is Claude's documented shape and Gemini CLI's required one; confirm Codex and Grok accept it. With `--agy` it prints `{"injectSteps":[{"systemMessage":{"systemMessage":"…"}}]}`.
  - Wired by `hooks/hooks.json` (Claude, Codex, Grok, Gemini extension) and a root `hooks.json` in Antigravity's flat format.
  - It is never load-bearing, because the block's step 1 already does the tick check. Skip Cursor and Copilot hook variants and any pi extension.
- **Interop:**
  - Turn-taking only, with no locking.
  - Boot warns when `proma/` has uncommitted changes.
  - Attribution comes from `Proma-Agent: <harness>/<model>` commit trailers, `last_agent:` and a `## Handoff` section in STATE.md.
  - The Progress Log moves to an append-only file.
  - agent-bridge stays separate.
- **Distribution, from one repo with no build:**
  - `.claude-plugin/` covers Claude, Grok and DeepSeek-TUI.
  - Root `plugin.json` covers Codex.
  - `package.json` with an npm bin and a `pi` key covers pi.
  - `gemini-extension.json` (`contextFileName: "AGENTS.md"`) covers Gemini CLI: `gemini extensions install <repo>`.
  - `.antigravity-plugin/plugin.json` plus root `hooks.json` covers Antigravity CLI, App and IDE: `agy plugin install <repo>`.
  - The generic `skills` installer covers everything else.
- **Verification:**
  - `proma check`, a linter covering schema, ID uniqueness, references, transitions and view freshness, runs in CI and a pre-commit hook.
  - Valid and invalid fixtures pin the linter.
  - A headless scenario runs on each Tier 1 harness: Claude, Codex, Grok, pi and Antigravity CLI (`agy`). Tier 2: Gemini CLI and Jules.
  - Run `agy plugin validate --strict` in CI.
  - A relay test has harness A do the first half and harness B the second.
  - There is one weak-model row (DeepSeek via OpenCode).

## Google Tools (added 2026-12-02)
| Tool | Status | How ProMa reaches it |
|---|---|---|
| Antigravity CLI `agy` / App / IDE | Google's main agent surface since 2026-05; Tier 1 | Reads AGENTS.md and `.agents/skills` natively. Ships as a plugin via `.antigravity-plugin/plugin.json`. Uses a native root `hooks.json` (flat SessionStart list, `injectSteps` output). Has no commands: skills are `/name`, named `proma:<skill>` inside a plugin. |
| Gemini CLI | API-key and enterprise only since 2026-06-18; still maintained (0.72) | Ships as an extension via `gemini-extension.json` (`contextFileName: AGENTS.md`). Reads `.agents/skills`. `hooks/hooks.json` must output JSON (`hookSpecificOutput.additionalContext`), not plain text. No TOML commands needed. |
| Jules (async, cloud VM, works on a branch) | Tier 2 | Reads root AGENTS.md only, with no skills or hooks, so the block must stand alone. npm and Node 22 are available, so `npx proma check` works. Needs the async-mode rule below. |
| Gemini Code Assist agent mode | Enterprise only; reads GEMINI.md, not AGENTS.md | Tier 3: an opt-in `proma init --gemini-md` stub. |
| Firebase Studio | Sunsetting (closes 2027-03-22) | Ignore. |

**Async-mode rule (new, driven by Jules):**
- **Unattended agents never commit to the default branch.** When running unattended, an agent commits only to its task branch.
- **The PR carries the state.** The agent records its STATE/BACKLOG changes and the Handoff in the PR description.
- **Questions move to the PR.** New IN items are filed in the branch and surfaced in the PR instead of waiting for an answer. Plan approval plus PR review replace "ask before committing".
- **The tick is lazy.** With no hooks, the tick check runs when the block or a skill is first used.
- **This reopens ID minting.** A Jules branch and a local session can both mint `TASK-042`. At minimum, `proma check` in CI fails the PR on duplicate IDs. Open question: is a `proma renumber` or a branch-scoped ID scheme needed?

## Fix First (v1 bugs, needed regardless)
- `hooks.json`: wrong schema, and a relative path that should point at the plugin root.
- `tick-check.js`: prints `{"notification":…}`, which is ignored; it should print plain text.
- Skills are missing the `name:` frontmatter.
- The inbox placeholder differs between `inbox file` and `boot`, so unanswered items are auto-resolved.
- The `answered` status is never archived.
- `tick` self-heal headers break the parsers.
- Field drift: `Opened` vs `Date opened`, `started` vs `task_started`, `stale` flag vs status, emoji vs text flags.
- `status` reads a `project:` field that doesn't exist.
- `task close` reads a `proma/epics/` directory that doesn't exist.
- `@proma` activation and context injection are described in the README but not implemented.

## YAGNI (explicitly out)
MCP server, locking (Jules branches are handled by the async-mode rule plus a CI duplicate-ID check), Gemini TOML commands, Cursor and Copilot hook variants, a pi extension, agent-bridge integration, DeepSeek-specific work, and Firebase Studio.

## Open Questions
- Use 8 `proma-*` skills, or one `proma` skill with reference files? Leaning toward 8. The cost is `/proma:proma-task` on Claude and Antigravity, which both namespace plugin skills.
- Do `.claude-plugin/`, root `plugin.json` (Codex), `.antigravity-plugin/` and `gemini-extension.json` coexist cleanly in one repo? Antigravity docs show `.claude-plugin` plus `.antigravity-plugin` side by side. Both Claude and Gemini read `hooks/hooks.json`, so it must use a schema both accept.
- Do Codex and Grok accept `hookSpecificOutput.additionalContext` on SessionStart?
- Jules ID collisions: is a CI check enough, or do we need `proma renumber`?
- Your local `gemini` is 0.37.1 (latest is 0.72.0); upgrade it before testing.
- Do root `plugin.json` (Codex) and `.claude-plugin/plugin.json` coexist cleanly? Verify before relying on it.
- npm package name availability (`proma` vs `proma-cli`).
- Does `npx skills add dpraj007/proma` already handle skill placement well enough?

## Next Steps
→ `/workflows:plan` for implementation details.
