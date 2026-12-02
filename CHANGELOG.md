# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## 2.0.0-alpha.0

ProMa 2.0 is a rewrite as a harness-agnostic protocol. The specification is `spec/PROTOCOL.md`; to upgrade a 1.x project follow [docs/MIGRATION.md](docs/MIGRATION.md).

### Breaking
- New file format (protocol 2.0). `ROADMAP.md`, `BACKLOG.md` and `INBOX.md` are flat lists of `### ID — Title` records with `- key: value` fields; the status lives in the `status:` field, not in a section. STATE.md uses frontmatter, a `## Flags` section and a `## Handoff` section.
- The instruction block moves from `CLAUDE.md` to `AGENTS.md` (`<!-- PROMA:START v2 -->` ... `<!-- PROMA:END -->`). `CLAUDE.md` only imports it with `@AGENTS.md`.
- Skills are renamed from `<name>` to `proma-<name>` (`proma-init`, `proma-boot`, `proma-epic`, `proma-task`, `proma-inbox`, `proma-adr`, `proma-tick`, `proma-status`).
- History moves from STATE.md sections into the append-only `proma/LOG.md`. The archive is `archive/YYYY-MM.md`. The tick is daily and never commits.
- Inbox gates are now `decision`, `review`, `signoff`, `resource`, `methodology` and `info`.
- A 1.x project must be converted with `proma migrate`; there is no other upgrade path.

### Added
- `proma` CLI (npm package `proma-cli`, Node 18+, zero dependencies): `init`, `check`, `render`, `tick`, `tick-status`, `next-id`, `hook`, `finalize-ids`, `migrate`, `upgrade`, `uninstall`. The CLI is optional: everything it does can be done by hand with `proma/PROTOCOL.md`.
- `proma check`: 41 stable lint rules (PROTOCOL §22) with `file:line` findings, `--strict`, `--json` and `--prev` for transition checks.
- `proma migrate`: converts a 1.x `proma/` directory (`--dry-run` by default, `--write` to apply), writes `proma/MIGRATION-REPORT.md`, backs up to `proma/.v1-backup-<date>/` and never commits.
- Provisional IDs for unattended agents (async mode, PROTOCOL §17) and `proma finalize-ids` to assign final IDs after a merge.
- `proma/PROTOCOL.md`, vendored into each project and read by agents before editing `proma/`; `proma/EXTENSIONS.md` for custom ID prefixes; `proma/LOG.md` with `merge=union`.
- Install packaging for Claude Code (plugin and marketplace), Codex, Grok Build, pi, Antigravity, Gemini CLI and `npx skills`: a neutral `context/PROMA.md`, a shared SessionStart hook (`proma hook session-start`) and Antigravity `hooks.json` and rules.
- Opt-in pre-commit hook (`proma init --pre-commit`) that runs `proma check`.
- Synthetic fixture corpus (`v1-clean`, `v1-drifty`, `v2-valid`, `v2-invalid/*`), a `node:test` suite with a lossless-migration property test, manifest lint (`scripts/check-manifests.mjs`) and CI on Linux, macOS and Windows with Node 18, 20 and 22.
- `docs/MIGRATION.md`, `docs/spike-results.md` and a developer `AGENTS.md` for this repository.

### Changed
- Skills are harness-neutral: they use the CLI when it is available and otherwise follow PROTOCOL.md by hand.
- Daily tick thresholds: inbox items turn yellow at 3 days and red at 7; a task is stale after 7 days without a LOG mention (PROTOCOL Appendix A).
- Every command shares one set of conventions: one root rule (`--root`, else the nearest `proma/STATE.md`), one argument parser, exit codes 0/1/2, results on stdout and warnings on stderr, and a full `--help`.
- All writes go through one atomic write set that writes `STATE.md` last, and originals can be backed up to `proma/.backup/<stamp>/`.
- Protocol versions are checked before every write (PROTOCOL §21): a major difference is refused, a minor difference warns.

### Removed
- `hooks/tick-check.js` and its test; the SessionStart hook is now `proma hook session-start`.
- The v1 skill folders `skills/<name>` (replaced by `skills/proma-<name>`).
- The v1 `CLAUDE.md` block, the `decisions/INDEX.md` and `archive/README.md` indexes, and the status-section headings in record files.

### Fixed
- The v1 tick committed on its own. The 2.0 tick, hook, `init`, `render`, `migrate` and `upgrade` never commit.
- v1 records could disagree with the section they sat in. The `status:` field is now the single source of truth, and `check` warns about a status section.

### Security
- Parsing is linear (ReDoS-safe), and an `EXTENSIONS.md` `pattern:` is compiled only from a restricted grammar.
- Files over 2 MB are skipped and a directory is read to at most 500 files; `check` reports both.
- The SessionStart hook prints only validated IDs and enums plus counts and dates, never titles or free text from records, has a 2 second deadline and always exits 0.
- Secret patterns are redacted in every finding message and parser snippet.
- Writes refuse symlinks and junctions inside `proma/`, and links elsewhere must resolve inside the project root.
- The pre-commit hook never installs packages: it uses `proma` on the PATH, then `node_modules/.bin/proma`, then `npx --no-install`, else it warns and exits 0.
- `uninstall` removes only what `init` recorded as added, and a lossy `.gemini/settings.json` rewrite is refused.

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
