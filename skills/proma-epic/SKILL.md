---
name: proma-epic
description: "Create, list, update or close epics (EPIC records in proma/ROADMAP.md) in a ProMa project, including the human signoff that closing an epic requires. Use when the user wants to define a milestone, see epic progress, edit exit criteria, or finish an epic."
---

# proma-epic

Manage epics. Record grammar and fields: PROTOCOL §3 and §4; statuses and transitions: §6; IDs: §7; closing: §11. Take the subcommand (`create`, `list`, `update`, `close`) from the user's request; default to `list`.

**Tools.** Use `proma <cmd>`; if it is not installed use `npx -y proma-cli <cmd>`; if neither runs, do the step by hand following PROTOCOL (below, `proma` means whichever worked). Your agent id is `<harness>/<model>` (§15). Today's date comes from `date +%F`, never a guess.

If `proma/STATE.md` is missing, stop and offer the proma-init skill. Edit records in place and keep unknown prose (§3).

## create

1. Ask for what the request lacks: a short imperative title and 2 to 5 exit criteria, each independently verifiable.
2. Epic scope is a human decision. Create the epic when the user's request asks for it; for an epic you think is needed, file an IN item (`gate: decision`) with the proma-inbox skill instead (§10).
3. Mint the ID: `proma next-id EPIC` (epics have no provisional IDs, §7; by hand: highest `EPIC-` number plus 1, two digits minimum). An unattended agent cannot create an epic (§17): it files an IN item for it.
4. Append the record to `proma/ROADMAP.md` (§3, §4): `status: open`, `opened: <today>`, and the required `#### Exit criteria` part with a `- [ ]` checklist.
5. If STATE `current_epic` is `none`, set it to the new epic. Log `opened` (§14), run `proma render`, then `proma check`.

## list

Read-only. Read `proma/ROADMAP.md`, and `proma/PROGRESS.md` `## Epics` when the view is fresh (`proma render --check` exits 0; §13): epic, title, status, tasks done out of total, criteria checked out of total. Say which epic is `current_epic`.

## update

Allowed: the title, the exit criteria (add, reword, check `[x]`), `note`. Tick a criterion only when you verified it; say how in the reply. Do not drop a criterion that is not yet met without the human's go-ahead: changing epic scope needs an IN item (§10). Epics do not block each other; express order with `blocked_by` on tasks (§11). Log `note` for a scope change, then `proma render` and `proma check`.

## close

An epic closes only through a signoff (§11). Never set `closed` directly.

1. Verify that every box in `#### Exit criteria` is `[x]` and every task of the epic is `done` or `cancelled`. If not, list what is missing and stop.
2. File the signoff with the proma-inbox skill: `gate: signoff`, `affects: EPIC-NN`, a question that summarizes what was delivered and asks for approval. Set the epic to `pending_closure` with `signoff: IN-NNN` (§4). Tell the human the IN item is waiting for them.
3. When that item is answered (the proma-boot skill applies it, §10):
   - approved: set the epic to `closed` with `closed: <today>`, move STATE `current_epic` to the next `open` epic or `none`, log `closed`.
   - rejected: set the epic back to `open`; it keeps `signoff` for history. Create tasks for the missing work.
4. `proma render`, `proma check`.

## Rules

- Leave changes uncommitted for review. Commit only when the user says so in this session, with the `Proma-Agent: <harness>/<model>` trailer (§16).
- Never put secrets in an epic or its criteria (§20).
