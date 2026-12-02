---
name: proma-boot
description: "Start a work session on a ProMa project: read the state and the previous agent's handoff, apply answered inbox items, run the daily tick if overdue, and pick the next task. Use when beginning or resuming work in a repo that has a proma/ folder, or when the user says 'boot', 'where was I' or 'what's next'."
---

# proma-boot

Run at the start of every session. This is PROTOCOL §8; follow the steps in order. **Do not write anything until step 1 is done.**

**Tools.** Use `proma <cmd>`; if it is not installed use `npx -y proma-cli <cmd>`; if neither runs, do the step by hand following PROTOCOL (below, `proma` means whichever worked). Your agent id is `<harness>/<model>` (§15).

## Steps

1. **Preflight (read-only).**
   - Get today's date: `date +%F` (PowerShell: `Get-Date -Format yyyy-MM-dd`). Never guess it.
   - In a git repo run `git status --porcelain -- proma/` before anything else and remember whether it printed anything (DIRTY). No git: skip.
   - `proma/STATE.md` missing: stop and offer the proma-init skill. STATE.md without a `protocol:` key is a v1 project: stop, suggest `proma migrate --dry-run`, and never write before the user agrees.
2. **Read** `proma/PROTOCOL.md` if you have not this session, then the STATE.md frontmatter and `## Handoff`. Run `proma check` and report its errors. A `protocol-skew` error means the project is newer than your tools (§21): stop writing.
3. **Consume the Handoff** (§5): who wrote it (`agent`), the `task`, `state`, the `next` step and anything `uncommitted`. This is what the previous agent, possibly from another harness, wants you to continue with.
4. **Relay guard** (§8.3). Ask the human before resuming or touching the files of the Handoff task when:
   - `state` is `mid-edit`, or
   - DIRTY and `last_agent` is not your id.
   Quote the Handoff `next` and `uncommitted` lines in the question. If the task is `in_progress` under another agent id but the tree is clean and `state` is `clean`, resume, and say whose task it was. Unattended (no human in the session, §17)? Do not resume it: file an IN item with `gate: decision` and pick another task.
5. **Apply answers** (§10). For each `open` IN in INBOX.md with text under `#### Answer` after the placeholder line: set `status: answered` and `answered: <today>`, act on the answer, drop the IN from every `blocked_by` (a `blocked` task whose list becomes `none` becomes `open`), update the records it concerns (an ADR gets `accepted` or `rejected`; an epic signoff follows §11) and log `answered` (§14). Leave unanswered items `open`. Never answer for the human.
6. **Tick.** If `last_tick` is before today (`proma tick-status` exits 1), run the proma-tick skill (`proma tick --agent <id>`, then its ADR scan).
7. **Pick** the task (§8.6). Resume `current_task` if it is non-terminal and step 4 allows it. Otherwise take the `open` task with `blocked_by: none`, highest priority first (`critical`, `high`, `normal`, `low`), preferring `current_epic`, then the lowest ID. Nothing pickable: say so and list the open IN items.
8. **Start** (§8.7). Set the task to `in_progress` (only if it is not already), set STATE `current_task`, `task_started` and `last_agent`, rewrite `## Handoff` with your agent id, the task, `state: clean`, a `next` line and `uncommitted`, and add a LOG line (`started`). Then `proma render` and `proma check`.
9. **Report** to the human in a few lines: epic and task, open IN items with their age and flag, overdue or red flags, warnings from `proma check`, and anything the relay guard held back.

## Rules

- Writes stay uncommitted for review. Commit only when the human says so in this session (§16), with the `Proma-Agent: <harness>/<model>` trailer.
- Keep the Handoff current at every checkpoint and before the session ends; set `state: mid-edit` the moment the files are left inconsistent.
- Cut scope before slipping, file an IN item for any epic scope change or irreversible step (§10), and write an ADR after 3 failed attempts at the same problem (§12).
- If `proma/` has no work for you (no pickable task, only open IN items), stop and tell the human; do not invent work.
