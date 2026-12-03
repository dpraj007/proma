---
name: proma-status
description: "Show a project status dashboard for a ProMa project: current epic and task, epic progress, task and inbox counts, flags, recent activity and tick health, as Markdown in the conversation or optionally as an HTML file. Use when the user asks how the project is going, for a progress report, an overview or a dashboard."
---

# proma-status

A read-only report. It never edits record files and never commits. Views and field meanings: PROTOCOL §5 (STATE.md), §13 (views), §14 (LOG).

**Tools.** Use `proma <cmd>`; if it is not installed use `npx -y proma-cli <cmd>`; if neither runs, read the files directly following PROTOCOL (below, `proma` means whichever worked).

## Steps

1. **Guard.** If `proma/STATE.md` is missing, say ProMa is not set up here and offer the proma-init skill. Stop.
2. **Format.** Markdown inline unless the user's request asks for HTML, or both. Ask only if it is unclear.
3. **Read the state.**
   - `proma/STATE.md` frontmatter (§5): `project` (the project name), `current_epic`, `current_task`, `task_started`, `last_tick`, `tick_count`, `last_agent`, `protocol`. The `## Flags` and `## Handoff` sections come from the body. The project name is the frontmatter `project` field, not any other line.
   - The views `proma/TODO.md` and `proma/PROGRESS.md` hold the queues, epic progress, counts and recent activity (§13). They are derived. `proma render --check` exits 1 when they are stale or missing; then run `proma render` (it only rewrites the two derived files), or compute the numbers from ROADMAP.md, BACKLOG.md, INBOX.md and `decisions/` yourself.
   - `proma/LOG.md`: the last lines for recent activity (the view quotes the last 10).
   - Health: `proma tick-status` (exit 1 = tick overdue) and `proma check`. Report findings by rule name and count; do not fix them here.
4. **Compute** only what the views do not give you:
   - days since `last_tick` (today minus the date; get today from `date +%F`);
   - inbox age per open item (today minus `opened`) and the oldest one;
   - tasks `in_progress` for 7 or more days with no LOG mention (stale, §9.6);
   - epic completion percent: checked criteria out of total.
5. **Markdown report.** Sections, in this order, skipping empty ones:
   - Header: project, protocol, today, days since the last tick, last agent.
   - Now: current epic and task, plus the Handoff `next` line and `state`.
   - Epics: table of epic, title, status, tasks done out of total, criteria, with a text bar such as `██████░░░░ 60%`.
   - Tasks: counts per status, and the top of the agent queue.
   - Inbox: open items with gate, age and flag (🔴 or 🟡), oldest first. State what the human needs to answer.
   - Decisions: ADR counts per status.
   - Recent activity: the last 5 LOG lines.
   - Health: tick overdue or fresh, `proma check` summary, red or yellow flags from `## Flags`.
6. **HTML (optional).** Only when asked. Write one self-contained file (inline CSS, no network, no scripts that fetch) with the same sections to `proma/dashboard.html`, and say it is a derived snapshot: do not commit it, and delete or regenerate it freely. Escape every value you copy from the records. Offer to open it, but do not open a browser unasked.

## Rules

- Read-only apart from the optional HTML file and the derived views. No secrets in the output (§20).
- Keep the report short enough to read at a glance; link ideas to IDs, not to full record text.
