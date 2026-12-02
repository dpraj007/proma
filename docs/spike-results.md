# Packaging Spike — Consolidated Results (2026-12-02)

The spike package was a throwaway `spike-pkg/` and is not part of this repository. The per-harness evidence logs were kept outside the repository because they contain local machine paths; this file holds the consolidated findings.

## Verified matrix

| Harness (version) | Install path that works | Skill name seen | AGENTS.md | `hooks/hooks.json` SessionStart | Plugin-root in hook command | Hook output reaching model | Headless flags |
|---|---|---|---|---|---|---|---|
| Claude Code 2.1.334 | `--plugin-dir`, or `plugin marketplace add` + `install` | `proma-spike:proma-hello` | ✅ native (built-in plugin); `@AGENTS.md` in CLAUDE.md imports it once | ✅ | `${CLAUDE_PLUGIN_ROOT}` | ✅ JSON `additionalContext` and plain text | `claude -p … --plugin-dir <abs> --model haiku --no-session-persistence` |
| Codex 0.152.1 | `plugin marketplace add <path>` (`.claude-plugin/marketplace.json` OK) + `plugin add` | `proma-spike:proma-hello` (`$proma-hello`) | ✅ | ✅ but **untrusted hooks are skipped silently**; trust is pinned to a hash and granted via `/hooks` (or per-run `-c hooks.state=…`) | `${CLAUDE_PLUGIN_ROOT}` and `${PLUGIN_ROOT}` both expanded | ✅ JSON and text | `codex exec -s read-only --ephemeral [-C dir] [--json]` |
| Grok Build 1.0.98 | `grok plugin install <path> --trust` (direct). A marketplace needs a `plugins/<name>/` layout | `proma-hello` (docs) | ✅ lists AGENTS.md and CLAUDE.md | ⚠ unverified (not signed in). Docs: SessionStart is observe-only and reads a top-level `systemMessage` | docs: `GROK_PLUGIN_ROOT` plus a `CLAUDE_PLUGIN_ROOT` alias | ⚠ likely not via `additionalContext` | `grok -p --trust --output-format …` |
| pi 1.0.4 | `pi install -l -a <path>` | `/skill:proma-hello` | ✅ | ❌ no shell hooks (TS extension only) | — | — | `pi -p --no-session -a` |
| `npx skills` 1.10.0 | `npx skills add <path> -y -a codex pi` → project `.agents/skills/` | uses `name:` frontmatter | — | — | — | — | — |
| Antigravity `agy` 1.5.22 | `agy plugin install <path>` | `proma-hello` (no prefix) | docs ✅ (unverified, no auth) | reads **only the root `hooks.json`** (flat agy format) | relative `./…` from the plugin dir (`PLUGIN_ROOT` env) | ⚠ unverified (no auth) | `agy -p … --output-format json` (skip-permissions flag exists; avoid it in conformance) |
| Gemini CLI 0.72.0 | `gemini extensions install <path> --consent` | `proma-hello` (no prefix) | ❌ not read unless `.gemini/settings.json` sets `context.fileName` | ✅ schema accepted | **only `${extensionPath}`**. `${CLAUDE_PLUGIN_ROOT}` is left literal. Hooks run in PowerShell on Windows with the project as cwd | ⚠ unverified (no auth) | `gemini -p … -o json` (+ `GEMINI_CLI_TRUST_WORKSPACE=true`) |

## Decisions (these close plan items D8 and D10 and the Codex-manifest question)

1. **Codex manifest goes in `.codex-plugin/plugin.json`, with no root `plugin.json`.**
   - A root `plugin.json` that carries the Agent Plugins `$schema` silently disables all Codex plugin hooks.
   - Grok reads a root `plugin.json` *before* `.claude-plugin/plugin.json`.
   - Dropping the root file removes both hazards.
2. **One `hooks/hooks.json` serves Claude, Codex, Grok and Gemini** by concatenating the two root variables:
   ```json
   {"hooks":{"SessionStart":[{"hooks":[{"type":"command","command":"node \"${CLAUDE_PLUGIN_ROOT}${extensionPath}/cli/proma.mjs\" hook session-start","timeout":10}]}]}}
   ```
   - Each harness substitutes its own variable. The shell (bash, or PowerShell on Windows) expands the other, undefined one to an empty string.
   - Verified live in Claude, and simulated for Gemini under both PowerShell and bash.
   - Codex expands `${CLAUDE_PLUGIN_ROOT}`. Grok aliases it (per the docs).
   - No SessionStart `matcher`, because Grok's `new`/`load` differ from Claude's `startup`.
3. **Antigravity gets the root `hooks.json`:** `node ./cli/proma.mjs hook session-start --format agy`. Ship `.antigravity-plugin/plugin.json` so agy does not auto-convert the Claude or Gemini manifests. Its strict validator warns that `hooks/hooks.json` is "never loaded", so CI uses non-strict `agy plugin validate`.
4. **The hook output format is explicit, never sniffed from env.**
   - Claude env vars leak into Codex hook processes when Codex is launched from Claude.
   - The default output is `hookSpecificOutput.additionalContext`, which Claude, Codex and Gemini accept. `--format agy` gives `injectSteps`.
   - Grok gets its context from the AGENTS.md block. The hook is never load-bearing.
5. **Skill naming: keep the `proma-*` prefix.**
   - Claude and Codex namespace plugin skills (`proma:proma-task`).
   - agy, Gemini, pi and `npx skills` expose bare names (`proma-task`), where an unprefixed `task` would collide.
   - D10's default stands.
6. **The plugin stays at the repo root.** Claude and Codex marketplaces accept `source: "./"`. Grok users install directly (`grok plugin install dpraj007/proma --trust`) rather than through a marketplace.
7. **pi:** `package.json` → `"pi": {"skills": ["./skills"]}` plus the keyword `pi-package`. No SessionStart; pi relies on the AGENTS.md block.
8. **Gemini:** `proma init` writes `.gemini/settings.json` with `context.fileName: ["AGENTS.md","GEMINI.md"]` (D2). This is confirmed necessary: Gemini does not read AGENTS.md by default.

## Install-doc requirements discovered
- **Codex:** run `/hooks` once to trust the ProMa hook, and again whenever the hook command changes. Until then the hook is skipped silently (the block still covers the tick).
- **pi:** headless and project trust need `-a`. Its default free model often rate-limits (429).
- **Gemini:** run in a trusted workspace, or set `GEMINI_CLI_TRUST_WORKSPACE=true` for scripted runs.

## Still unverified (needs auth, then a re-run of the per-harness recipes)
- **Grok:** does the hook fire, which variable holds the root, does the context reach the model, and does AGENTS.md double-load when CLAUDE.md contains `@AGENTS.md`? Needs `grok login --device-code`.
- **agy:** does the hook fire, does `injectSteps` reach the model, and does AGENTS.md + GEMINI.md double-load? Needs agy sign-in.
- **Gemini:** is `additionalContext` injected, and is the project `context.fileName` effective? Needs an API key or enterprise auth.

These are prerequisites for the Phase 7 conformance runs on Grok, agy and Gemini.
