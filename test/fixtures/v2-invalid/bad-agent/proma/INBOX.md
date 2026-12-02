# INBOX — Lighthouse

Questions for the human. Write the answer below the placeholder line in `#### Answer`.

### IN-003 — Backoff ceiling for the uplink
- status: answered
- gate: decision
- opened: 2026-11-29
- affects: TASK-004, TASK-006
- answered: 2026-12-02

#### Context
The retry loop needs a ceiling so a dead link does not drain the battery.

#### Question
What is the maximum backoff interval?

#### Answer
<!-- answer below this line -->
Cap at 5 minutes, and document it in the failure-modes page.

### IN-004 — Budget for a spare modem
- status: open
- gate: resource
- opened: 2026-11-28
- affects: TASK-005
- flag: yellow

#### Context
The north station has no spare radio. A unit costs roughly two weeks of the hardware allowance.

#### Question
May we spend the allowance on one spare modem?

#### Answer
<!-- answer below this line -->

### IN-005 — Sign-off: close EPIC-03 (Public dashboard)
- status: open
- gate: signoff
- opened: 2026-11-30
- affects: EPIC-03

#### Context
Both exit criteria are met and every task of the epic is closed or cancelled.

#### Question
Do you approve closing EPIC-03?

#### Answer
<!-- answer below this line -->

### IN-006 — Review: ADR-001 stock map component
- status: resolved
- gate: review
- opened: 2026-11-27
- affects: ADR-001
- answered: 2026-11-30
- closed: 2026-12-02

#### Question
Please review ADR-001 and accept or reject it.

#### Answer
<!-- answer below this line -->
Accepted.

### IN-007 — Which sampling interval for the pilot stations?
- status: open
- gate: methodology
- opened: 2026-11-23
- affects: none
- flag: red

#### Context
Ten-second samples give the best wind-gust data but triple the radio airtime.

#### Question
Do we pilot at 10 s or 30 s sampling?

#### Answer
<!-- answer below this line -->
