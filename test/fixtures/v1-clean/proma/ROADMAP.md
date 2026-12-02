# ROADMAP — Lighthouse

**Terminal goal:** Ship firmware for coastal weather stations, a telemetry uplink, and a public dashboard of live station readings.

---

### EPIC-01 — Station Firmware Baseline
- **status:** active
- **created:** 2026-09-14
- **closed:** (empty)
- **exit_criteria:**
  - [x] Sampling cadence agreed with human (IN-002)
  - [x] MCU board and RTOS selected (TASK-002)
  - [ ] All sensor drivers merged and bench-tested
  - [ ] Brownout-safe flash logging verified on hardware
- **blocked_by:** (none)
- **blocks:** EPIC-02

---

### EPIC-02 — Telemetry Uplink and Public Dashboard
- **status:** active
- **created:** 2026-10-05
- **closed:** (empty)
- **exit_criteria:**
  - [x] Telemetry packet schema v1 frozen (TASK-012, ADR-001)
  - [ ] Uplink field-tested on one pier station
  - [ ] Dashboard live with station list
  - [ ] Imperial/metric unit toggle shipped
- **blocked_by:** (none)
- **blocks:** (none)

---

## Closed Epics

_(Epics move here on closure.)_

## Deferred Epics

_(Epics move here when deferred via human approval.)_
