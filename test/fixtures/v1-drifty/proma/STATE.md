# STATE — Lighthouse

- **state:** active
- **current_epic:** EPIC-02 — Telemetry Uplink and Public Dashboard
- **current_task:** TASK-021 — Dashboard historical charts
- **task_started:** 2026-11-28
- **last_completed:** TASK-018 — Uplink retry with jittered backoff
- **last_completed:** TASK-016 — Storm-gust event detector
- **station_sync:** 2026-11-27 (nightly job)
- **last_tick:** 2026-11-03
- **tick_count:** 7
- **session_start:** 2026-12-01

## Open Flags

- 🔴 IN-006 — Reference-mast log access (22d, blocks TASK-029 full-archive run)
- 🟡 IN-007 — Dashboard hosting scope (14d, blocks TASK-020, TASK-021)
- 🟡 TASK-017 — in review since 2026-11-10, no checkpoint

## Weekly Summary (tick-07)
_Week of 2026-10-27 to 2026-11-02_

- **Shipped:** EPIC-01 tasks swept (13 total archived); firmware v2 sampling loop in test
- **Stalled:** nothing
- **Flagged:** none open at the time
- **Next:** TASK-014 rewrite sampling loop
- **At-risk:** EPIC-03 start date depends on reference-mast access

## Progress Log
- 2026-09-14: Project scaffolded via /proma:init
- 2026-09-14: IN-001 filed (project goals)
- 2026-09-16: IN-001 answered; EPIC-01 goals confirmed
- 2026-09-28: Filed IN-002 (sampling cadence)
- 2026-10-02: ADR-001 accepted (CBOR packets)
- 2026-10-08: Filed IN-003 (reference-mast access, first request)
- 2026-10-12: EPIC-01 closed after sign-off
- 2026-10-15: Tick archived TASK-001..TASK-007, IN-001, IN-002
- 2026-10-20: Created EPIC-02 work breakdown
- 2026-10-27: Created EPIC-03 (Calibration Campaign)
- 2026-11-03: Tick archived TASK-008..TASK-013, IN-003
- 2026-11-04: Started TASK-014
- 2026-11-05: Filed IN-004; started EXP-001 (sensor drift)
- 2026-11-09: IN-004 answered and resolved
- 2026-11-10: Filed IN-006 (log access), TASK-017 notebook started
- 2026-11-12: IN-005 answered and resolved
- 2026-11-14: TASK-014 done; firmware v2 flashed
- 2026-11-14: ADR-002 accepted (two-point calibration, revisit Q1)
- 2026-11-16: TASK-015 done; spawned TASK-022
- 2026-11-18: TASK-016 done
- 2026-11-18: Filed IN-007 (dashboard hosting scope)
- 2026-11-20: IN-008 filed; TASK-029 started with sample logs
- 2026-11-22: IN-009 filed (station naming)
- 2026-11-24: TASK-018 done
- 2026-11-25: Started TASK-019
- 2026-11-27: nightly station_sync job added (cron on the build host)
- 2026-11-28: Started TASK-021
- 2026-11-29: TASK-023..TASK-025 dropped in scope cut (never archived)
- 2026-11-30: All EPIC-03 exit criteria checked; filed IN-010, IN-011
- 2026-12-01: Session booted via /proma:boot

## Boot Log
- 2026-11-09: Booted; tick overdue, skipped
- 2026-11-24: Booted; tick overdue, skipped
- 2026-12-01: Booted; tick overdue by 28d (last_tick 2026-11-03)
- Status: working TASK-021; IN-006 and IN-007 awaiting human

## Self-Heal Log
### Self-Heal — 2026-10-15 (tick-06)
- Repaired: current_task set to none (TASK-006 not found in BACKLOG)
### Self-Heal — 2026-11-03 (tick-07)
- Warning: IN-003 appears in both INBOX and archive
- Warning: EPIC-01 closed but EXIT criterion 3 has no matching TASK
