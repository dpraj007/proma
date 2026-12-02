---
name: proma-tick
description: "Run the ProMa daily tick: archive finished records, flag stale inbox items and tasks, self-heal STATE.md, re-render the views, then look for decisions that deserve an ADR. Use when the tick is overdue (last_tick is before today), when the user asks for the daily sweep or maintenance, or when boot or a hook reports it."
---

# proma-tick

The tick is PROTOCOL §9. The CLI does the mechanical part; the judgment part is yours. It is idempotent within a day and never commits.

**Tools.** Use `proma <cmd>`; if it is not installed use `npx -y proma-cli <cmd>`; if neither runs, do the step by hand following PROTOCOL (below, `proma` means whichever worked). Your agent id is `<harness>/<model>` (§15).

If `proma/STATE.md` is missing, stop and offer the proma-init skill.

## Steps

1. **Is it due?** Run `proma tick-status`: exit 0 means fresh, exit 1 overdue, exit 2 no project here. If fresh, say so and stop, unless the user asked to run it anyway (`proma tick --force`). Unattended agents tick only when overdue and when they are editing `proma/` anyway (§17).
2. **Preview if unsure.** `proma tick --dry-run` prints what would change and writes nothing.
3. **Run it.** `proma tick --agent <harness>/<model>`. It archives terminal records closed 7 or more days ago into `archive/YYYY-MM.md`, marks open items that now have an answer as `answered`, resolves items answered earlier, cleans `blocked_by` lists, flags stale inbox items (yellow at 3 days, red at 7) and stale `in_progress` tasks, self-heals STATE.md, re-renders `TODO.md` and `PROGRESS.md`, bumps `last_tick` and `tick_count`, logs a `tick` line, and prints a summary. It never runs git.
   - Exit 1 is a refusal (corrupt STATE.md, protocol skew, mixed line endings). Report the message; do not work around it. `--force-eol` only with the user's go-ahead.
   - If the summary lists items it set to `answered`, apply them by hand as §10 says (act on the answer, update the records it concerns).
   - If it reports duplicate IDs, the tick only reports them: file an IN item and never renumber (§9.7).
4. **Without the CLI**, follow §9 steps 1 to 10 by hand; ticking by hand is safe. Move archived records verbatim, never edit what is in `archive/`, and rewrite `## Flags`, `last_tick`, `tick_count` and `last_agent` last.
5. **Judgment: ADR candidates** (§9.8). Read the LOG lines since the previous `last_tick` and the open tasks. Look for:
   - an epic with 3 or more open tasks and no ADR affecting it;
   - a decision visible in the LOG or in task `note`/`outcome` fields that ruled out an alternative and has no ADR;
   - the same problem logged 3 or more times (an ADR is mandatory, §12).
   Suggest each candidate to the human in one line; do not create the ADR yourself unless they agree (then use the proma-adr skill).
6. **Verify and report.** Run `proma check`. Report: what was archived, which flags are now red or yellow, what was healed, the next task, ADR candidates, and anything needing the human. Name the red items first.

## Rules

- Leave the changes uncommitted. Commit only if the user says so in this session, with a subject like `chore(pm): tick <date>` and the `Proma-Agent: <harness>/<model>` trailer (§16).
- Never answer an inbox item for the human, however old it is (§10).
