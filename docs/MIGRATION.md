# Migrating from ProMa 1.x to 2.0

ProMa 2.0 changes the file format, the instruction block and the skill names. `proma migrate` converts a v1 `proma/` directory for you and loses nothing: a value that has no 2.0 equivalent goes into a `note:` field or verbatim under an `## Unmigrated` heading, and the report lists every transform. This guide covers what changes, how to run it safely, how to read the result and how to undo it.

The authority for every mapping is `spec/PROTOCOL.md` Appendix B (v1 to v2 field mapping). The migrated project is checked by `proma check` as the last step.

## What changes in 2.0

| Area | ProMa 1.x | ProMa 2.0 |
|---|---|---|
| Record files | Status sections (`## Active`, `## Completed`, `## Open`, `## Resolved`, `## Closed Epics`, ...) with bold-key fields | Flat lists in `ROADMAP.md`, `BACKLOG.md`, `INBOX.md`. The status lives only in a `status:` field; the one `##` heading allowed is `## Unmigrated` |
| Record syntax | Bold keys such as `**Status:** pending` | `### TASK-014 — Title`, then `- key: value` lines (PROTOCOL §3) |
| STATE.md | `- **key:** value` list plus Progress Log, Boot Log and summary sections | YAML-style frontmatter, a `## Flags` section and a `## Handoff` section. History moves to `LOG.md` |
| History | Sections inside STATE.md | Append-only `proma/LOG.md` (merged with `merge=union` via `.gitattributes`) |
| Archive | `archive/YYYY-MM-DD.md` and an `archive/README.md` index | `archive/YYYY-MM.md`, no index |
| ADR index | `decisions/INDEX.md` | None; the ADR files are the index |
| Instructions | A block in `CLAUDE.md` | A block in `AGENTS.md` (between `<!-- PROMA:START v2 -->` and `<!-- PROMA:END -->`). `CLAUDE.md` only gets an `@AGENTS.md` import line |
| Spec | The plugin carried the rules | `proma/PROTOCOL.md` is vendored into the project; agents read it before editing `proma/` |
| Skills | `skills/init`, `boot`, `epic`, `task`, `inbox`, `adr`, `tick`, `status` | `skills/proma-init`, `proma-boot`, `proma-epic`, `proma-task`, `proma-inbox`, `proma-adr`, `proma-tick`, `proma-status` |
| Hook | `hooks/tick-check.js` | `proma hook session-start` (shared by every harness that supports hooks) |
| Tools | None | An optional zero-dependency Node CLI, `proma` (npm package `proma-cli`), for deterministic IDs, rendering, the tick and the linter. Everything it does can be done by hand with PROTOCOL.md |
| Harnesses | Claude Code | Claude Code, Codex, Grok Build, pi, Antigravity, Gemini CLI, and any agent that reads `AGENTS.md` |
| Unattended agents | Not supported | Provisional IDs and `proma finalize-ids` (PROTOCOL §17) |

Other things that behave differently: the daily tick never commits (v1 did), and `ROADMAP.md`, `BACKLOG.md` and `INBOX.md` each hold only their own record type.

## Before you start

- Node.js 18 or newer is needed to run the CLI. The CLI has no dependencies.
- Commit or back up your work first. Start from a clean `git status` so the migration shows up as one reviewable diff.
- `migrate` never runs git and never commits. You commit yourself after reviewing.
- Run it where `proma/STATE.md` is reachable: from the project root, from a subdirectory, or with `--root <dir>`.

Use the `proma` command if it is installed. Otherwise run the CLI entry file of a checkout of this repository as `node <path-to-checkout>/cli/proma.mjs <command>`. Every example below works either way.

## Steps

1. **Preview.**

   ```
   proma migrate --dry-run
   ```

   `--dry-run` is the default. It writes only `proma/MIGRATION-REPORT.md` and prints a summary:

   ```
   proma migrate (dry run): protocol 1.x -> 2.0
     records: 3 epics, 27 tasks (13 archived), 12 inbox items (4 archived), 3 ADRs, 1 extension prefixes
     transforms 29, notes 30, unmigrated 1, dropped 24, warnings 3
     check after migration: 0 error(s), 3 warning(s)
   wrote proma/MIGRATION-REPORT.md; nothing else was changed.
   Review it, then run `proma migrate --write`.
   ```

   (This output is from the synthetic `test/fixtures/v1-drifty` project.)

2. **Read `proma/MIGRATION-REPORT.md`** (next section). Nothing has been converted yet, so you can stop here.

3. **Apply.**

   ```
   proma migrate --write
   ```

   It first copies `proma/` to `proma/.v1-backup-<date>/` and verifies the copy byte for byte; if the backup fails nothing is changed. Then it writes every change in one set, vendors `proma/PROTOCOL.md`, moves the `CLAUDE.md` block to `AGENTS.md`, re-renders `TODO.md` and `PROGRESS.md`, and runs `proma check`. Use `--agent <id>` to name the agent in the LOG summary line (default: the `PROMA_AGENT` environment variable, else `unknown`).

   Exit code 0 means the migrated project has no `check` errors. Exit code 1 means no `proma/` was found, the project is not recognisable as v1 or is newer than the tool, the backup failed, or `check` reported errors after writing. Warnings do not fail the run.

   Running it again on a migrated project prints `already protocol 2.x ... nothing to do` and changes nothing.

4. **Review the diff.**

   ```
   git status
   git diff
   ```

   Read `AGENTS.md`, `CLAUDE.md` and the records you care about. `proma/MIGRATION-REPORT.md` is a record of the run; keep it until you have reviewed it, then delete it or commit it as you prefer.

5. **Commit yourself.** `migrate` does not. Include `proma/` and the changed instruction files. A suitable message is `chore(pm): migrate proma/ to protocol 2.0`. The two backup folders are added to `.gitignore` by `migrate`, so they will not be staged.

## Reading the report

`proma/MIGRATION-REPORT.md` opens with a summary (record counts, and how many entries each section has) and then these sections:

| Section | Meaning | What to do |
|---|---|---|
| **Mapped (every transform)** | One line per migrated record: the v1 text next to the v2 value, e.g. `TASK-015: status "🏆 done" -> done, priority "high" -> high` | Skim for a mapping you disagree with and fix the record by hand |
| **Moved to note** | v1 text that has no 2.0 field and was kept in the record's `note:` field (original status wording, `started` dates, prose after a priority, blockers that were epics, missing archive fields) | Keep, trim or turn into real fields. Notes are one line each |
| **Unmigrated** | Content that fits nothing in 2.0 (for example an unknown STATE key). It is kept verbatim under `## Unmigrated` in the file it came from | Move it somewhere that suits it, then delete the `## Unmigrated` heading. See below |
| **Dropped (and where the content went)** | v1 structure that 2.0 does not have: status section headings, `decisions/INDEX.md`, `archive/README.md`, STATE history sections and fields, the v1 views. Each line says where the content went (usually `LOG.md` or the backup) | Check that the destination named is the one you expect. Nothing in this list is lost |
| **Warnings** | Judgement calls: a `pending_closure` epic that still has open tasks was set back to `open`; a closed epic with no sign-off record got a reconstructed IN in the archive; hand-written text in `TODO.md`/`PROGRESS.md` exists only in the backup; mixed line endings were normalised | Read each one. These are the lines most likely to need a human decision |
| **Check after migration** | The `proma check` result for the migrated project | Fix the errors (there should be none) and decide about each warning |

Excerpts from the fixture run:

```
## Moved to note
- BACKLOG.md:40 TASK-017: v1 status: in_progress (notebook shipped, awaiting review); v1 started: 2026-11-10

## Unmigrated (kept verbatim under ## Unmigrated)
- STATE.md field: - **station_sync:** 2026-11-27 (nightly job)

## Warnings
- ROADMAP.md:21 EPIC-03: pending_closure but reopened: 5 task(s) not done (TASK-017, TASK-022, TASK-026, TASK-029, TASK-030)
```

### The `## Unmigrated` section

Anything under `## Unmigrated` in STATE, BACKLOG, ROADMAP or INBOX is text `migrate` refused to guess about. It is allowed to stay (it is the one `##` heading PROTOCOL §3 permits in those files), but `check` reports it as an `unmigrated-content` warning until you resolve it. Move each item to where it belongs (a field, a `note:`, an ADR, a project-specific doc) and delete the heading.

## After migrating: `check` warnings

Run `proma check` (add `--strict` to see what CI would reject). Common findings right after a migration:

| Rule | Why it appears | Fix |
|---|---|---|
| `unmigrated-content` | An `## Unmigrated` section exists | Resolve it as above |
| `blocked-mismatch` | An `open` or `in_progress` task still lists a `blocked_by` item, or a `blocked` task lists none | If the blocker is real, set `status: blocked`; if it is stale, set `blocked_by: none`. `proma tick` also cleans references to finished work |
| `stale-view` | `TODO.md` or `PROGRESS.md` differs from a fresh render | `proma render` |
| `unregistered-prefix` | A custom ID prefix is not in `proma/EXTENSIONS.md` | Register it (see the FAQ) |

The full list of rules is the table in PROTOCOL §22. Then run `proma tick` once so the flags and the views are current, and commit.

## Restoring from the backup

There are two safety nets, and neither is committed.

- `proma/.v1-backup-<date>[-n]/` is a full copy of the v1 `proma/` directory (everything except earlier backups), verified before anything changed. A second migration on the same day gets `-2`, `-3`, and so on.
- `proma/.backup/<YYYYMMDD-HHMMSS>/` holds the original of each existing file outside `proma/` that the run replaced, under its original relative path (for example `CLAUDE.md`). `.gitignore` and `.gitattributes` only get lines appended, so they are not copied there.

To undo, in order of preference:

1. **If you committed before migrating and have not committed since:** discard the working tree changes with git (for example `git restore .` for tracked files, then delete the new untracked files `migrate` created such as `AGENTS.md`, if it did not exist before). Check `git status` afterwards.
2. **From the backup folder:** delete the migrated files in `proma/` (keep the two backup folders), copy the contents of `proma/.v1-backup-<date>/` back into `proma/`, and copy `CLAUDE.md` back from `proma/.backup/<stamp>/`. Remove the v2 block from `AGENTS.md` (or delete the file if `migrate` created it).

After restoring, v1 will work as before. You can run `proma migrate --dry-run` again whenever you are ready. Delete the backup folders once you are happy with the migration; they are plain directories.

## Reinstalling the plugin for 2.0

Migrating the files does not update the plugin in your harness. Remove the 1.x plugin and install 2.0 for each harness you use by following the install section of the [README](../README.md#install-matrix). The README covers Claude Code, Codex, Grok Build, pi, Antigravity, Gemini CLI and `npx skills`.

Things you will notice afterwards:

- The skills are named `proma-init`, `proma-boot` and so on. In Claude Code and Codex the plugin namespace is added in front (for example `proma:proma-boot`); other harnesses show the bare `proma-*` name.
- The CLI is optional. Without it, the skills and `proma/PROTOCOL.md` tell the agent how to do the same work by hand.
- Codex skips untrusted hooks silently. Run `/hooks` once to trust the ProMa SessionStart hook (the AGENTS.md block still covers the daily tick until you do).
- Gemini CLI does not read `AGENTS.md` by itself. `proma init` writes a `.gemini/settings.json` entry that makes it do so, but `init` refuses an existing project, so for a migrated project add `"context": { "fileName": ["AGENTS.md", "GEMINI.md"] }` to `.gemini/settings.json` by hand, merging it into any settings you already have.

## FAQ

**I used my own ID prefixes, such as `EXP-` or `OBS-`.**
v1 kept these in a "Local Extensions" section; `migrate` moves each registry entry into `proma/EXTENSIONS.md` (the report lists them under Dropped). Records that use a registered prefix stay valid. Records of a custom type live in the file you name in the registry entry. See PROTOCOL §18 for the format (`file`, optional `pattern`, optional `note`). An ID-shaped heading with a prefix that is not registered is an `unregistered-prefix` warning.

**I edited the v1 block in `CLAUDE.md` by hand.**
`migrate` replaces the block with the v2 block in `AGENTS.md` and an `@AGENTS.md` line in `CLAUDE.md`. Block lines that differ from the stock v1 text are not discarded: they are appended to `AGENTS.md` under a heading named "ProMa v1 local rules (moved from the v1 block)", with a comment asking you to review them. Delete the ones that no longer apply. The original `CLAUDE.md` is kept in `proma/.backup/<stamp>/`. Text in `CLAUDE.md` outside the block is left alone.

**My files use Windows (CRLF) line endings or have a BOM.**
`migrate` keeps the line endings and BOM of every file it replaces, and new files are written with LF (PROTOCOL §2). A file that mixes both styles is normalised to its dominant style and reported as a warning. Later commands such as `upgrade` and `uninstall` refuse to rewrite a mixed file unless you pass `--force-eol`. If git converts line endings on checkout, set `* text=auto eol=lf` in `.gitattributes` or normalise before you migrate.

**My project is not at the current directory.**
Every command finds the project by walking up from the current directory to the nearest `proma/STATE.md`. Use `--root <dir>` to name it explicitly, for example `proma migrate --dry-run --root ../other-project`.

**The v1 project has no `epic` on a task.**
The task gets `epic: EPIC-01`, a `note: epic unknown` and an inbox item asking you to assign it.

**An archived v1 record lost detail.**
v1 archive tables did not record every field, so the migrated archive record carries a note saying which fields (for example priority and opened date) were not recorded. The v1 file is in the backup.

**Can I keep using the plugin without the CLI?**
Yes. PROTOCOL.md describes every operation, and the skills use the CLI only when it is available. The CLI adds deterministic IDs, rendering and the linter.

**Something else went wrong.**
`migrate` never deletes your backup and never commits. Restore as above and open an issue with the relevant lines of `MIGRATION-REPORT.md`, with project details removed.
