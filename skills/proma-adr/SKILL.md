---
name: proma-adr
description: "Create, list or supersede architecture decision records (ADR files in proma/decisions/) in a ProMa project. Use when a decision rules out a real alternative, after three failed attempts at the same problem, or when the user wants to document or review past decisions."
---

# proma-adr

ADRs are the project's memory of why. Record grammar and fields: PROTOCOL §3 and §4; statuses: §6; IDs: §7; file naming and when to write one: §12. Take the subcommand (`create`, `list`, `supersede`) from the user's request; default to `list`.

**Tools.** Use `proma <cmd>`; if it is not installed use `npx -y proma-cli <cmd>`; if neither runs, do the step by hand following PROTOCOL (below, `proma` means whichever worked). Your agent id is `<harness>/<model>` (§15). Today's date comes from `date +%F`, never a guess.

If `proma/STATE.md` is missing, stop and offer the proma-init skill.

## create

Write an ADR for any decision that rules out a real alternative, and always after 3 failed attempts at the same problem (§12).

1. Gather, asking for what the request lacks: title (a noun phrase), context, at least two real options with trade-offs, the decision and why, consequences, and `affects` (IDs, or `none`). Ask whether the human must approve it.
2. Mint the ID: `proma next-id ADR`. By hand: highest `ADR-` number in `proma/decisions/` filenames, headings and `archive/` plus 1 (§7). Unattended agents use `proma next-id ADR --provisional` (§17).
3. Create `proma/decisions/ADR-NNN-<slug>.md`: exactly one record per file, the filename ID equal to the heading ID, `<slug>` the lowercase hyphenated title cut to 50 characters (§12). Use the fields of §4 and the body parts Context, Options, Decision and Consequences; `spec/templates/ADR.md` in the ProMa package has the skeleton.
4. Status: `proposed` when the human must approve it (also file an IN with `gate: review`, `affects: ADR-NNN`, using the proma-inbox skill). Only the human accepts decisions that change scope (§12); a decision within your own remit may be written as `accepted`.
5. Log `opened` (§14), then `proma check`.

## list

Read-only. Read each `proma/decisions/ADR-*.md` heading and `status`: ID, title, status, opened, affects. Count per status. The ADRs are never archived (§9).

## supersede

An accepted ADR is never edited in substance (§12). Create the new ADR with `create`, then set the old one to `superseded` with `superseded_by: ADR-NNN` (§4, §6) and log it as a `note`. Only the human may overturn a decision that changed scope: ask first.

## Rules

- Moving a `proposed` ADR to `accepted` or `rejected` happens when the human answers its IN item (§10), or on their direct instruction.
- Never put secrets in an ADR (§20).
- Leave changes uncommitted for review. Commit only when the user says so in this session, using a subject like `docs(adr): ADR-003 <title>` and the `Proma-Agent: <harness>/<model>` trailer (§16).
