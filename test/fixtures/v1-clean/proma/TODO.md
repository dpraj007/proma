# TODO — Lighthouse

Two-queue task system: BACKLOG (agent work) + INBOX (human decisions).

---

## Agent Queue (TASK-NNN)

| ID | Title | Priority | Status | Epic | Blocked By |
|---|---|---|---|---|---|
| TASK-001 | Bring up LTE modem on bench station | high | blocked | EPIC-02 | IN-004 |
| TASK-003 | Write anemometer pulse-counting driver | normal | open | EPIC-01 | (none) |
| TASK-005 | Implement 10-minute averaging buffer | high | open | EPIC-01 | (none) |
| TASK-006 | Add brownout-safe flash logging | critical | in_progress | EPIC-01 | (none) |
| TASK-007 | Document sensor wiring harness | low | open | EPIC-01 | (none) |
| TASK-008 | Add metric/imperial toggle to dashboard | normal | open | EPIC-02 | (none) |
| TASK-010 | Field-test uplink on pier station | high | blocked | EPIC-02 | IN-004 |
| TASK-011 | Publish nightly station summary JSON | normal | blocked | EPIC-02 | TASK-010 |

## Human Queue (IN-NNN)

| ID | Title | Type | Status | Blocking | Flag |
|---|---|---|---|---|---|
| IN-003 | Dashboard default units | scope | answered | TASK-008 | |
| IN-004 | Provision LTE SIM cards for uplink test | resource | pending | TASK-001, TASK-010 | yellow |
| IN-005 | Calibration protocol: two-point or three-point | methodology | pending | none | |
