---
name: proma-task
description: "Create, list, update or close tasks (TASK records in proma/BACKLOG.md) in a ProMa project. Use when the user wants to add a task, see the backlog, change a task's status, priority or blockers, or mark a task done or cancelled."
---

# proma-task

Manage tasks. Record grammar and fields: PROTOCOL §3 and §4; statuses, priorities and legal transitions: §6; IDs: §7. Take the subcommand (`create`, `list`, `update`, `close`) from the user's request; default to `list`.

**Tools.** Use `proma <cmd>`; if it is not installed use `npx -y proma-cli <cmd>`; if neither runs, do the step by hand following PROTOCOL (below, `proma` means whichever worked). Your agent id is `<harness>/<model>` (§15). Today's date comes from `date +%F`, never a guess.

If `proma/STATE.md` is missing, stop and offer the proma-init skill. Edit records in place; do not reorder or reformat records you are not changing (§3).

## create

1. Ask for what the request lacks: title, **epic** (required: there are no tasks without an epic, §4; if none fits, use the proma-epic skill first), priority (default `normal`), a one-line `summary`, and what blocks it, if anything.
2. Mint the ID: `proma next-id TASK`. By hand: the highest `TASK-` number in BACKLOG.md, `archive/` and `decisions/` plus 1, written in the same edit that creates the record (§7). Unattended agents use `proma next-id TASK --provisional` (§17).
3. Append the record at the end of `proma/BACKLOG.md` (§3, §4) with `status: open`, or `blocked` when `blocked_by` names an ID, and `opened: <today>`. `blocked_by` takes `none` or `TASK-`/`IN-` IDs, never an `EPIC-` ID (§4): point at the epic's gate task or an IN item instead.
4. Log `opened` in `proma/LOG.md` (§14). Run `proma render`, then `proma check`.

## list

Read-only. Use the views if they are fresh (`proma render --check` exits 0), else read BACKLOG.md directly: `proma/TODO.md` `## Agent queue` has the open work (§13). Apply filters from the request (epic, status, priority); by default hide `done` and `cancelled`. Show ID, title, priority, status, epic and blocked_by, then a count line per status.

## update

1. Find the record. Changes are allowed on `status`, `priority`, `blocked_by`, `summary`, `note` and `epic`.
2. A status change must be a legal transition (§6): `open` to `in_progress`, `blocked` or `cancelled`; `in_progress` to `done`, `blocked`, `open` or `cancelled`; `blocked` to `open` or `cancelled`. Refuse anything else, and never reopen a `done` or `cancelled` task: create a new one.
3. `blocked` needs `blocked_by` other than `none`; a task whose blockers are all gone goes back to `open`.
4. Starting work (`in_progress`): set STATE `current_task`, `task_started` and `last_agent`, and log `started` (§8.7).
5. Log the change (`blocked`, `unblocked`, `cancelled` or `note`), refresh the Handoff (§5), then `proma render` and `proma check`.

## close

1. Ask the user for a one-line `outcome`, or take it from the work just done (never include secrets, §20).
2. Set `status: done` (or `cancelled` with the reason in `outcome`), `closed: <today>` and `outcome`. Leave the record in BACKLOG.md; the tick archives it (§9).
3. If it is STATE `current_task`, set `current_task` and `task_started` to `none`. Log `closed`. Update `## Handoff` with the next step (§5).
4. Check the epic (§11): if every box in its `#### Exit criteria` is checked and every task of the epic is terminal, tell the user and offer to file the signoff with the proma-epic skill.
5. `proma render`, `proma check`.

## Rules

- Unattended (no human in the session, §17): use provisional IDs, work on your task branch, do not edit STATE.md; put the Handoff and the new IDs in the PR body.
- Leave changes uncommitted for review. Commit only when the user says so in this session, with the `Proma-Agent: <harness>/<model>` trailer (§16). Typical subjects: `feat(task): TASK-014 ...`, `chore(pm): ...`.
