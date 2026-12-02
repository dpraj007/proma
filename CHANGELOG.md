# Changelog

## 1.0.1

### Fixed
- SessionStart hook never fired: `hooks/hooks.json` used a flat array with a relative path. It now uses Claude Code's plugin hooks schema with `${CLAUDE_PLUGIN_ROOT}`.
- `hooks/tick-check.js` printed a `notification` field that Claude Code ignores. It now emits `hookSpecificOutput.additionalContext`, reads the project directory from the hook's stdin `cwd`, and never hangs without stdin.
- Inbox placeholder mismatch: `inbox` wrote `<!-- Human fills in here -->` while `boot` only recognised `<!-- Fill in your answer here -->`, so unanswered items could be auto-resolved. All writers now use `<!-- Fill in your answer here -->`, and `boot` treats both strings (and whitespace-only answers) as unanswered.
- Items set to `Status: answered` by `inbox answer` were never consumed. `boot` now resolves `answered` items that have a real answer, and `tick` archives any leftover `answered` items.
- README: removed the unimplemented `claude @proma` auto-load claim (run `/proma:boot` once; the `CLAUDE.md` block persists) and corrected the sentinel to `<!-- PROMA:START -->` / `<!-- PROMA:END -->`.

### Added
- `LICENSE` (MIT), `.gitignore`, `CHANGELOG.md`.
- Tests for the hook: `node --test "hooks/*.test.mjs"` (Node 18+, no dependencies).

## 1.0.0

- Initial release: general-purpose project management plugin for Claude Code based on the KEEL protocol.
- Skills: `init`, `boot`, `epic`, `task`, `inbox`, `adr`, `tick`, `status`.
- Pure-markdown state under `proma/` (STATE, ROADMAP, BACKLOG, INBOX, TODO, ADRs, archive).
