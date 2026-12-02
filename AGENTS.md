# AGENTS.md: developing ProMa

This file is for agents and people working on the ProMa repository itself. It is not the instruction block that ProMa installs into other projects (that lives in `spec/agents-block.md`). The protocol is `spec/PROTOCOL.md`; read it before changing anything it defines.

## Layout

- `spec/`: `PROTOCOL.md` (normative, vendored into projects), `agents-block.md` (the block `init` injects), `templates/` (initial file contents).
- `cli/`: the optional `proma` CLI. `cli/proma.mjs` only dispatches to `cli/commands/<name>.mjs`; logic lives in `cli/lib/` (read `cli/lib/README.md` first: API reference and command conventions) and `cli/lib/migrate/` (v1 to v2).
- `skills/proma-*/SKILL.md`: the 8 harness-neutral skills. `context/PROMA.md` and `rules/AGENTS.md` (a byte-identical copy) are the short "ProMa is installed" context.
- `hooks/hooks.json` and the root `hooks.json`: SessionStart hooks (Claude/Codex/Grok/Gemini, and Antigravity).
- Manifests: `.claude-plugin/`, `.codex-plugin/`, `.antigravity-plugin/`, `gemini-extension.json`, `package.json` (npm `proma-cli`, bin `proma`).
- `scripts/`: `run-tests.mjs`, `check-manifests.mjs`, `validate-agy.mjs`.
- `test/unit/`: `node:test` suites. `test/fixtures/`: synthetic projects (see its README for the rule-to-fixture map).
- `docs/`: `plans/`, `brainstorms/`, `MIGRATION.md`, `spike-results.md`.

## Tests

- `node scripts/run-tests.mjs` runs everything (Node 18+). `--coverage` adds `--experimental-test-coverage`. Run the whole suite before you finish; CI runs Linux, macOS and Windows on Node 18, 20 and 22.
- `PROMA_PERF_SCALE=<n>` stretches every timing assertion (CI uses 4); use it on a slow machine.
- `PROMA_SKIP_PACK=1` skips the `npm pack` contents test.
- Tests freeze the date with `PROMA_TODAY=2026-12-02`. Helpers are in `test/unit/_helpers.mjs` (`fixture()`, `tempCopy()`, `tempDir()`). Some tests skip when symlinks cannot be created (three on Windows without privileges); that is expected.
- `PROMA_REAL_FIXTURES=<dir>` points a local-only test at copies of real projects. It is skipped in CI; never commit what it reads.
- Write the failing test first. A bug fix needs a regression test.

## Hard constraints (`test/unit/constraints.test.mjs`)

- Zero runtime dependencies: no dependency sections in `package.json`, and `cli/` imports only `node:` builtins and relative files.
- Every file in `cli/` is at most 400 lines and every top-level function at most 50 lines. Split a module instead of squeezing it.
- No mutation of parsed documents; edit helpers return new objects. Text is LF in memory; restore EOL and BOM only when writing (`serializeText`).
- Parsers never throw on bad project content (they collect `errors`); programmer or environment faults throw `PromaError`.

## Command conventions (`cli/lib/README.md`, "Command conventions")

- A command module default-exports `{ name, summary, usage, run(args, io) -> exit code }`. The dispatcher answers `--help` itself.
- Every command takes `--root <dir>`; otherwise it walks up from the cwd to the nearest `proma/STATE.md` (`resolveRoot`). `init` never walks up.
- One argument parser (`parseArgs` through `parseOrUsage`); no positionals unless declared.
- Exit codes: 0 success, 1 the project needs attention (check errors, refused write, no project), 2 usage or internal error. `tick-status` and `hook` are the two documented exceptions.
- Results go to stdout, warnings, notes and errors to stderr.
- `usage` is the full help, built with `buildHelp`. `test/unit/conventions.test.mjs` and `help.test.mjs` enforce all of this.

## Write safety

- Compute every new file first, then call `writeAll` once. It validates, writes temp files, backs up, then renames: new files and archive first, `proma/STATE.md` LAST (the commit marker).
- `backup: true` copies the originals to `proma/.backup/<stamp>/`; there is no rollback, the backups are the recovery path.
- Refuse symlinks inside `proma/`, refuse to rewrite mixed line endings without `--force-eol`, and call `assertWritable` (protocol skew) before any write command.
- No command, hook or test helper ever runs `git commit`, `git push` or installs a package.

## Changing the spec

- A change to `spec/PROTOCOL.md` must update the §22 rule table, `cli/lib/spec.mjs` (the code mirror; `spec-drift.test.mjs` fails on drift), the matching `test/fixtures/v2-invalid/<rule>/` fixture with its `expect.json`, and the fixtures README map.
- A new field, enum or file also needs the templates in `spec/templates/`, the skills and the migration mapping (Appendix B) checked.
- Bump the protocol version only for a real format change (PROTOCOL §21).

## Manifests and versions

- All versioned manifests must carry the same version as `package.json`. Check with `node scripts/check-manifests.mjs` (CI runs it).
- `rules/AGENTS.md` must stay byte-identical to `context/PROMA.md`. `package.json` `files` is a whitelist: add new shipped folders there.

## Fixtures

- Fixtures are synthetic only (the fictional Lighthouse project). Never commit real project data, names, paths or emails, in fixtures, docs or commit messages.
- `test/fixtures/v1-drifty` is `-text` so its CRLF and BOM bytes survive; keep it that way.

## Style and git

- LF line endings (`.gitattributes` enforces them). Plain markdown, no emoji in docs.
- Conventional commits (`feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `chore:`). Do not commit, push or tag without the human's go-ahead.
