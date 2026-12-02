# INBOX — Human Work Queue

Agent writes IN-NNN items. Human fills the `#### Answer` section.
Agent consumes answers on next session start.

---

## Open

### IN-006 — Reference-mast log access
- **Date opened:** 2026-11-10
- **Gate type:** resource
- **Status:** pending
- **Blocking:** TASK-029
- **Informs:** EPIC-03
- **Flag:** 🔴

#### Context
The calibration notebook has only one sample month of the harbor reference-mast logs. The full archive needs an access agreement with the harbor office.

#### Question
Can you request read access to the full reference-mast log archive and tell me where it will be delivered?

#### Answer
<!-- Human fills in here -->

---

### IN-007 — Dashboard hosting and data freshness
- **Date opened:** 2026-11-18
- **Gate type:** scope
- **Status:** pending
- **Blocking:** TASK-020 | TASK-021 | EPIC-02
- **Informs:** ADR-003
- **Flag:** 🟡

#### Context
Free static hosting means readings are published every 5 minutes at best. Live data needs a small paid server. The map and chart design depend on which one we pick.

#### Question
Is a 5-minute delay acceptable for the public dashboard, or do we need near-live data?

#### Answer
<!-- Human fills in here -->

---

### IN-008 — Chart averaging window
- **Date opened:** 2026-11-20
- **Type:** methodology
- **Status:** answered
- **Blocking:** TASK-021
- **Informs:** EPIC-02
- **Flag:** (empty)

#### Context
Raw 10 s samples make the 7-day charts unreadable. Averaging hides short gusts.

#### Question
What averaging window should the historical charts use?

#### Answer
Use 10-minute means and draw the min/max as a light band behind the line. Gusts already have their own event markers.

---

### IN-009 — Station naming convention
- **Date opened:** 2026-11-22
- **Gate type:** advisory
- **Status:** resolved
- **Blocking:** none
- **Informs:** EPIC-02
- **Flag:** (empty)

#### Context
Stations are currently `st-01` to `st-04`. The dashboard would read better with place names.

#### Question
Is it fine to name stations after nearby headlands (for example `pier-north`)?

**Answer:** Yes, headland names are fine. Keep them lowercase with hyphens and never rename a station once it has reported.

#### Answer
<!-- Fill in your answer here -->

---

### IN-010 — Sign-off: Close EPIC-03 (Calibration Campaign)
- **Opened:** 2026-11-30
- **Type:** decision
- **Status:** pending
- **Flag:** none
- **Affects:** EPIC-03

**Request:** All exit criteria for EPIC-03 are satisfied. Please confirm closure.

**Evidence:**
  - [x] Humidity drift characterized (EXP-001) — satisfied
  - [x] Pressure offsets fitted per station — satisfied
  - [x] Two-point calibration protocol accepted (ADR-002) — satisfied

**On approval:** Mark EPIC-03 closed, move to Closed Epics, archive scoped tasks, advance STATE to next epic.

---

### IN-011 — Review: ADR-003 (Move station map to vector tiles)
- **Opened:** 2026-11-30
- **Type:** decision
- **Status:** pending
- **Flag:** none
- **Affects:** ADR-003, TASK-020

**Request:** Please review and approve or reject ADR-003.

**Summary:** Use self-hosted vector tiles for the station map to avoid the raster provider's request cap.

**File:** proma/decisions/ADR-003-move-station-map-to-vector-tiles.md

**On approval:** Update ADR-003 status to accepted.
**On rejection:** Update ADR-003 status to rejected, document reason.

---

## Resolved

### IN-004 — Flash write-endurance budget
- **Date opened:** 2026-11-05
- **Gate type:** methodology
- **Status:** resolved
- **Blocking:** TASK-019
- **Informs:** EPIC-02
- **Flag:** (empty)

#### Context
The store-and-forward queue writes often. The flash part is rated for 100k erase cycles per sector.

#### Question
What lifetime should we design the flash wear budget for?

#### Answer
Design for 5 years of service at one write per 10 minutes, with wear leveling across at least 8 sectors.

---

### IN-005 — Spare sensor purchase for EXP-001
- **Date opened:** 2026-11-06
- **Gate type:** resource
- **Status:** resolved
- **Blocking:** none
- **Informs:** EPIC-03
- **Flag:** (empty)

#### Context
EXP-001 needs a fresh batch of humidity sensors to rule out a bad batch.

#### Question
May I order six more sensors from the same supplier?

#### Answer
Approved. Order six, ship to the workshop.
