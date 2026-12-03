# Archive — 2026-11

### IN-001 — Which radio module for the stations?
- status: resolved
- gate: decision
- opened: 2026-11-02
- affects: EPIC-01
- answered: 2026-11-05
- closed: 2026-11-06

#### Question
Which radio module do we standardize on?

#### Answer
<!-- answer below this line -->
Use the sub-GHz module; it has the range we need.

### TASK-001 — Write the sensor poll loop
- status: done
- epic: EPIC-01
- priority: critical
- blocked_by: none
- opened: 2026-11-03
- closed: 2026-11-10
- outcome: Poll loop reads all four sensors every 10 seconds.

### TASK-002 — Vendor the calibration library
- status: cancelled
- epic: EPIC-01
- priority: normal
- blocked_by: none
- opened: 2026-11-03
- closed: 2026-11-16
- note: vendor library dropped, calibration written in-house

### EPIC-01 — Sensor firmware baseline
- status: closed
- opened: 2026-11-02
- closed: 2026-11-18
- signoff: IN-002

#### Exit criteria
- [x] All four sensors readable from firmware
- [x] Host-side tests pass in CI

### IN-002 — Sign-off: close EPIC-01 (Sensor firmware baseline)
- status: resolved
- gate: signoff
- opened: 2026-11-16
- affects: EPIC-01
- answered: 2026-11-17
- closed: 2026-11-18

#### Question
Do you approve closing EPIC-01?

#### Answer
<!-- answer below this line -->
Approved.
