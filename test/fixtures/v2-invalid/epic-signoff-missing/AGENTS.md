# Lighthouse

Firmware and telemetry for a small network of coastal weather stations.

## Build
- `make firmware` builds the station image; `make test` runs the host-side tests.
- Station code is C99; tooling is Python 3.11.

<!-- PROMA:START v2 -->
## ProMa — project management (protocol 2.0)
Work here is tracked in `proma/` (markdown). Read `proma/PROTOCOL.md` before editing anything in `proma/`.
**Every session, before other work (PROTOCOL §8):**
1. Get today's date (`date +%F`, or `Get-Date -Format yyyy-MM-dd` in PowerShell); if in git, run `git status --porcelain -- proma/` first; read `proma/STATE.md`.
2. If `## Handoff` says `mid-edit`, or another agent left uncommitted `proma/` changes, ask the human before resuming.
3. Apply answered items in `proma/INBOX.md`. If `last_tick` is before today, run the tick (`proma tick`, or PROTOCOL §9 by hand).
4. Pick the highest-priority task with `status: open` and `blocked_by: none`.
**Rules:** every task has an epic · 3 failed attempts → ADR · cut scope before slipping · batch questions to the human in INBOX · views are derived (`proma render`) · update `## Handoff` and `last_agent` at every checkpoint.
**Git:** never commit without the human's OK in this session; add the trailer `Proma-Agent: <harness>/<model>`.
**Unattended** (no human)? Task branch only, provisional IDs, state in the PR body (PROTOCOL §17).
**Tools:** `proma <cmd>` or `npx -y proma-cli <cmd>`; otherwise follow PROTOCOL by hand.
If `proma/` does not exist, do nothing unless asked to set up ProMa.
<!-- PROMA:END -->

## Style
- Keep sensor drivers free of heap allocation.
- Every uplink message is versioned; never change a frame without bumping it.
