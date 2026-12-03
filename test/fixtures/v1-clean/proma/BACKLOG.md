# BACKLOG — Agent Work Queue

Pull from top. Priority order: critical > high > normal > low.
Within a tier, pick unblocked items first.

---

## Active

### TASK-001 — Bring up LTE modem on bench station
- **priority:** high
- **status:** blocked
- **epic:** EPIC-02
- **blocked_by:** IN-004
- **created:** 2026-09-14
- **completed:** (empty)
- **summary:** Get the LTE modem attaching and sending a heartbeat from the bench station; needs test SIM cards.
- **outcome:** (filled on completion)

### TASK-003 — Write anemometer pulse-counting driver
- **priority:** normal
- **status:** open
- **epic:** EPIC-01
- **blocked_by:** (none)
- **created:** 2026-10-08
- **completed:** (empty)
- **summary:** Count reed-switch pulses with debounce and convert to wind speed using the vendor transfer curve.
- **outcome:** (filled on completion)

### TASK-005 — Implement 10-minute averaging buffer
- **priority:** high
- **status:** open
- **epic:** EPIC-01
- **blocked_by:** (none)
- **created:** 2026-11-18
- **completed:** (empty)
- **summary:** Ring buffer of 10 s samples producing 10-minute means, min and max per channel (per IN-002).
- **outcome:** (filled on completion)

### TASK-006 — Add brownout-safe flash logging
- **priority:** critical
- **status:** in_progress
- **epic:** EPIC-01
- **blocked_by:** (none)
- **created:** 2026-11-20
- **completed:** (empty)
- **summary:** Write readings to flash with a journal so a power dip mid-write never corrupts the log.
- **outcome:** (filled on completion)

### TASK-007 — Document sensor wiring harness
- **priority:** low
- **status:** open
- **epic:** EPIC-01
- **blocked_by:** (none)
- **created:** 2026-11-22
- **completed:** (empty)
- **summary:** Pin map and connector photos for the five-sensor harness so field crews can swap parts.
- **outcome:** (filled on completion)

### TASK-008 — Add metric/imperial toggle to dashboard
- **priority:** normal
- **status:** open
- **epic:** EPIC-02
- **blocked_by:** (none)
- **created:** 2026-11-26
- **completed:** (empty)
- **summary:** Metric default with a persisted toggle for imperial units, per IN-003.
- **outcome:** (filled on completion)

### TASK-010 — Field-test uplink on pier station
- **priority:** high
- **status:** blocked
- **epic:** EPIC-02
- **blocked_by:** IN-004
- **created:** 2026-11-27
- **completed:** (empty)
- **summary:** Run the uplink for 72 hours on the pier station and record dropped-packet rate.
- **outcome:** (filled on completion)

### TASK-011 — Publish nightly station summary JSON
- **priority:** normal
- **status:** blocked
- **epic:** EPIC-02
- **blocked_by:** TASK-010
- **created:** 2026-11-28
- **completed:** (empty)
- **summary:** Nightly job that rolls 10-minute means into a per-station daily summary file for the dashboard.
- **outcome:** (filled on completion)

---

## Completed

### TASK-009 — Scaffold dashboard static site
- **priority:** normal
- **status:** done
- **epic:** EPIC-02
- **blocked_by:** (none)
- **created:** 2026-11-10
- **completed:** 2026-12-01
- **summary:** Static site skeleton with station list page and build pipeline.
- **outcome:** Skeleton builds in under 20 s; station list renders from a fixture JSON file.

### TASK-012 — Define telemetry packet schema v1
- **priority:** high
- **status:** done
- **epic:** EPIC-02
- **blocked_by:** (none)
- **created:** 2026-11-12
- **completed:** 2026-12-01
- **summary:** Fix field order, units and versioning for the uplink packet.
- **outcome:** Schema v1 frozen at 38 bytes per reading using CBOR (see ADR-001).
