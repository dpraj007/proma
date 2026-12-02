# BACKLOG — Lighthouse

Agent work queue. One flat list of tasks; status lives only in the `status` field.

### TASK-003 — Freeze the telemetry packet format
- status: done
- epic: EPIC-02
- priority: high
- blocked_by: none
- opened: 2026-11-19
- closed: 2026-11-26
- summary: Settle the frame layout and the version byte so the uplink work can start.
- outcome: Frame v1 frozen; layout documented in docs/packet.md.

### TASK-004 — Add retry backoff to the uplink loop
- status: in_progress
- epic: EPIC-02
- priority: high
- blocked_by: none
- opened: 2026-11-27
- summary: Retry failed sends with capped exponential backoff and a persistent queue.

### TASK-005 — Order the spare satellite modem
- status: blocked
- epic: EPIC-02
- priority: normal
- blocked_by: IN-004, TASK-004
- opened: 2026-11-28
- summary: One spare unit for the north station; waits for budget approval and the loop rewrite.

### TASK-006 — Document uplink failure modes
- status: open
- epic: EPIC-02
- priority: low
- blocked_by: none
- opened: 2026-11-29
- summary: Write the ops-facing page: what each failure looks like and what to do.

### TASK-007 — Build a custom map widget
- status: cancelled
- epic: EPIC-03
- priority: low
- blocked_by: none
- opened: 2026-11-20
- closed: 2026-11-30
- note: replaced by the stock map component (ADR-001)

### TASK-008 — Publish the station status page
- status: done
- epic: EPIC-03
- priority: normal
- blocked_by: none
- opened: 2026-11-21
- closed: 2026-11-28
- outcome: Status page live, refreshes every 60 seconds.

### IN-008 — Which dashboard colors?
- status: open
- gate: info
- opened: 2026-12-01
- affects: none

#### Question
Any preference?

#### Answer
<!-- answer below this line -->
