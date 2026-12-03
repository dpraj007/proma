# ROADMAP — Lighthouse

**Terminal goal:** Ship firmware for coastal weather stations, a telemetry uplink, and a public dashboard of live station readings.

---

### EPIC-02 — Telemetry Uplink and Public Dashboard
- **status:** active
- **created:** 2026-10-12
- **closed:** (empty)
- **exit_criteria:**
  - [x] Firmware v2 flashed to all four stations
  - [x] Uplink retries survive a tower outage
  - [ ] Store-and-forward queue drains in order
  - [ ] Dashboard live with map and 7 d charts
- **blocked_by:** (none)
- **blocks:** (none)

---

### EPIC-03 — Calibration Campaign
- **status:** pending_closure
- **created:** 2026-10-27
- **closed:** (empty)
- **exit_criteria:**
  - [x] Humidity drift characterized (EXP-001)
  - [x] Pressure offsets fitted per station
  - [x] Two-point calibration protocol accepted (ADR-002)
- **blocked_by:** EPIC-01
- **blocks:** (none)

---

## Closed Epics

### EPIC-01 — Station Firmware v1
- **status:** closed
- **created:** 2026-09-14
- **closed:** 2026-10-12
- **exit_criteria:**
  - [x] Sampling cadence agreed (IN-002)
  - [x] All sensor drivers merged
  - [x] Brownout-safe flash logging verified
- **blocked_by:** (none)
- **blocks:** EPIC-02

## Deferred Epics

_(Epics move here when deferred via human approval.)_

## Local Extensions

### EXP — Calibration Experiments
- **prefix:** `EXP-NN` (NN zero-padded to 3 digits in practice, e.g. EXP-001)
- **meaning:** one calibration experiment per file
- **location:** `proma/experiments/EXP-NNN-<slug>.md`
- **id pattern:** `EXP-\d{3}` (grep-before-mint over `proma/experiments/`)
- Agents may create EXP items when a calibration run needs a written protocol; note it in the STATE Progress Log.
