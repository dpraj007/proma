---
name: proma-inbox
description: "File, answer or list inbox items (IN records in proma/INBOX.md), the questions an agent needs a human to decide. Use when work is blocked on a human decision, review, signoff or resource, when the user wants to answer a pending question, or to see what is waiting on them."
---

# proma-inbox

The inbox is how agents ask the human questions without stalling. Record grammar and fields: PROTOCOL §3 and §4; gates and statuses: §6; answers: §10; IDs: §7. Take the subcommand (`file`, `answer`, `list`) from the user's request; default to `list`.

**Tools.** Use `proma <cmd>`; if it is not installed use `npx -y proma-cli <cmd>`; if neither runs, do the step by hand following PROTOCOL (below, `proma` means whichever worked). Your agent id is `<harness>/<model>` (§15). Today's date comes from `date +%F`, never a guess.

If `proma/STATE.md` is missing, stop and offer the proma-init skill. Edit records in place and keep unknown prose (§3).

## file

File an item before changing epic scope, closing an epic, any irreversible external effect (message, deploy, spend) or deleting files outside `archive/` (§10). Otherwise prefer to decide yourself.

1. Batch related questions into one item, one clear question each. Pick the gate: `decision`, `review`, `signoff`, `resource`, `methodology` or `info` (§6). `info` never blocks.
2. Mint the ID: `proma next-id IN`. By hand: highest `IN-` number across INBOX.md and `archive/` plus 1 (§7). Unattended agents use `proma next-id IN --provisional`, and never wait for the answer (§17).
3. Append the record to `proma/INBOX.md` (§3, §4): `status: open`, the gate, `opened: <today>`, `affects:` the records concerned (informational only), and the body parts `#### Context`, `#### Question` and `#### Answer`. The Answer part holds the exact placeholder line from §10 and nothing else.
4. For each task that cannot proceed, set `blocked_by` to the IN ID and `status: blocked` (§4, legal from `open` or `in_progress`). Then continue with another task.
5. Log `opened` (§14), run `proma render` and `proma check`. Tell the human: the ID, the question, what is blocked, and that they answer by editing `proma/INBOX.md` under `#### Answer`. Never put secrets in an item (§20).

## answer

Humans normally answer by editing the file. If the user gives you the answer in this session, write their words after the placeholder line, as given. Never answer for them, whatever the age of the item.

1. Find the item (ask which one if the request is unclear). An item counts as answered when text other than whitespace or comments follows the placeholder before the next heading (§10).
2. Apply it as §10 describes: `status: answered`, `answered: <today>`; act on the answer; remove the ID from every `blocked_by` and set the tasks whose list became `none` to `open`; update the records it concerns (an ADR becomes `accepted` or `rejected`; an epic signoff follows §11). Log `answered`.
3. Do not resolve or archive it: the tick sets `resolved` and `closed` (§9).
4. `proma render`, `proma check`. Report which tasks were unblocked.

## list

Read-only. Show open items first: ID, title, gate, age in days (today minus `opened`), flag, affects; then `answered` ones. The tick sets flags: `yellow` at 3 days and `red` at 7 (§9), so compute the age yourself if `last_tick` is old. `proma/TODO.md` `## Human queue` has the same table when fresh (`proma render --check` exits 0). Finish with a count per status and call out red items.

## Rules

- An `open` item with no answer stays `open`; an `answered` or `resolved` item must contain an answer (§10).
- Leave changes uncommitted for review. Commit only when the user says so in this session, with the `Proma-Agent: <harness>/<model>` trailer (§16).
