---
name: proma-init
description: "Set up ProMa project management in the current project: scaffolds proma/ (state, roadmap, backlog, inbox, log, protocol copy) and the instruction block in AGENTS.md. Use when the user wants to start tracking work with ProMa, says 'init proma' or 'set up project management', or proma/ does not exist yet."
---

# proma-init

Scaffold ProMa in the current project. `proma init` does the whole job; this skill gathers the inputs and checks the result. Formats and file roles are in PROTOCOL §2 (`proma/PROTOCOL.md` once installed; `spec/PROTOCOL.md` in the ProMa package).

**Tools.** Use `proma <cmd>`; if it is not installed use `npx -y proma-cli <cmd>`; if neither runs (no Node 18+ or no network), see step 4. Below, `proma` means whichever worked.

## Steps

1. **Guard.**
   - If `proma/STATE.md` exists, stop: ProMa is already set up. Point to the proma-boot skill. Re-scaffolding (`--force`) only if the user explicitly asks; it saves every replaced file under `proma/.backup/<stamp>/`.
   - If `proma/` exists with v1 files (STATE.md without a `protocol:` key), do not init. Tell the user to review `proma migrate --dry-run` and ask before `proma migrate --write`.
   - Run from the project root. `init` never walks up and refuses to nest inside another ProMa project.
2. **Inputs.** From the user's request take the project name and a one-line description; ask for whatever is missing and wait. Work out your agent id, `<harness>/<model>` (PROTOCOL §15), for example `codex/gpt-5.5`.
3. **Run it.**
   ```
   proma init "<name>" "<description>" --agent <harness>/<model>
   ```
   Add flags only when the user's setup calls for them:
   - `--claude` creates the CLAUDE.md stub (`@AGENTS.md`) even when Claude Code is not detected; without the flag `init` creates it only when Claude Code is detected or `.claude/` exists, and adds the line to an existing CLAUDE.md.
   - `--gemini` merges `.gemini/settings.json` (also done when `.gemini/` exists).
   - `--gemini-md` creates GEMINI.md. Opt-in; it makes Antigravity load the instructions twice, so say so first.
   - `--pre-commit` installs a git pre-commit hook that runs `proma check` (only if none exists).
4. **No CLI at all.** Do not improvise file contents. Copy the files named in PROTOCOL §2 from the ProMa package's `spec/templates/`, replacing the tokens listed there, and insert `spec/agents-block.md` into AGENTS.md. If the package is not available either, ask the user to install Node 18+ or the package instead.
5. **Verify.** Run `proma check`. It should print nothing and exit 0. Fix or report any finding.
6. **Report.** List every file `init` touched (it prints them) and the seeded records: `EPIC-01`, `TASK-001` (blocked) and `IN-001` (the human's first question: goals and priorities). Tell the user to answer IN-001 under `#### Answer` in `proma/INBOX.md`, then run the proma-boot skill.

## Rules

- Leave the changes uncommitted for review. Offer to commit, and commit only if the user says yes (PROTOCOL §16); use a conventional subject such as `chore(pm): init ProMa` and the `Proma-Agent: <harness>/<model>` trailer.
- Never overwrite an existing AGENTS.md or CLAUDE.md by hand: `init` merges the block, backs up first and writes `AGENTS.md.proma-new` when a hand-edited block would otherwise be replaced. If that file appears, show the user the difference.
- No secrets in any `proma/` file (PROTOCOL §20).
