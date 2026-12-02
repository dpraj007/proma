# INBOX — Human Work Queue

Agent writes IN-NNN items. Human fills the `#### Answer` section.
Agent consumes answers on next session start.

---

## Open

### IN-003 — Dashboard default units
- **Date opened:** 2026-11-26
- **Gate type:** scope
- **Status:** answered
- **Blocking:** TASK-008
- **Informs:** EPIC-02
- **Flag:** (empty)

#### Context
The dashboard will be public and the first stations are in a region that uses metric, but visitors from elsewhere are expected.

#### Question
Should the dashboard default to metric, imperial, or follow the browser locale?

#### Answer
Default to metric. Add a toggle for imperial and remember the choice in local storage. Do not guess from locale.

---

### IN-004 — Provision LTE SIM cards for uplink test
- **Date opened:** 2026-11-27
- **Gate type:** resource
- **Status:** pending
- **Blocking:** TASK-001 | TASK-010
- **Informs:** EPIC-02
- **Flag:** yellow

#### Context
The bench station and the pier station both need a data-only SIM to test the LTE uplink. Nothing can be field-tested without them.

#### Question
Can you order two data-only SIM cards (low-volume plan is fine) and tell me when they arrive?

#### Answer
<!-- Human fills in here -->

---

### IN-005 — Calibration protocol: two-point or three-point
- **Date opened:** 2026-12-01
- **Gate type:** methodology
- **Status:** pending
- **Blocking:** none
- **Informs:** EPIC-01
- **Flag:** (empty)

#### Context
Bench tests show the humidity sensor is close to linear between 30% and 80% but bends near saturation. A two-point salt-solution calibration is cheaper; three-point is more accurate at the high end.

#### Question
Should the standard calibration protocol use two reference points or three?

#### Answer
<!-- Fill in your answer here -->

---

## Resolved

### IN-002 — Wind sensor sampling cadence
- **Date opened:** 2026-11-18
- **Gate type:** methodology
- **Status:** resolved
- **Blocking:** TASK-005
- **Informs:** EPIC-01
- **Flag:** (empty)

#### Context
Sampling faster costs battery; sampling slower can miss gusts. The averaging buffer design depends on this.

#### Question
What sampling interval and averaging window should the stations use for wind?

#### Answer
Sample every 10 seconds, report 10-minute means plus the min and max in each window. Keep gust detection as a separate later task.
