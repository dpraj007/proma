# BACKLOG — Agent Work Queue

Pull from top. Priority order: critical > high > normal > low.
Within a tier, pick unblocked items first.

---

## Active

### TASK-014 — Rewrite sampling loop for firmware v2
- **priority:** high
- **status:** done (shipped v2)
- **epic:** EPIC-02
- **blocked_by:** (none)
- **created:** 2026-11-04
- **completed:** 2026-11-14
- **summary:** Replace the polling loop with a timer-driven scheduler to cut idle current draw.
- **outcome:** Idle draw fell from 11 mA to 3 mA; v2 flashed to all four stations.

### TASK-015 — Characterize humidity sensor drift
- **priority:** high
- **status:** 🏆 done
- **epic:** EPIC-03
- **blocked_by:** (none)
- **Opened:** 2026-11-05
- **completed:** 2026-11-16
- **summary:** Quantify long-run drift of the capacitive humidity sensors against the salt-solution reference (EXP-001).
- **outcome:** Drift is about 1.8 %RH per month above 85 %RH; correction table proposed (see TASK-022).

### TASK-016 — Storm-gust event detector
- **priority:** normal
- **status:** ✅ done
- **epic:** EPIC-02
- **blocked_by:** (none)
- **Date opened:** 2026-11-06
- **completed:** 2026-11-18
- **summary:** Flag any 3 s gust above 25 m/s and force an immediate uplink outside the normal schedule.
- **outcome:** Detector merged; replayed against the October storm trace with no false triggers.

### TASK-017 — Calibration notebook: pressure offset
- **priority:** normal
- **status:** in_progress (notebook shipped, awaiting review)
- **epic:** EPIC-03
- **blocked_by:** (none)
- **created:** 2026-11-08
- **started:** 2026-11-10
- **stale:** true
- **completed:** (empty)
- **summary:** Notebook that fits per-station barometer offsets against the reference mast.
- **outcome:** (filled on completion)

### TASK-018 — Uplink retry with jittered backoff
- **priority:** high
- **status:** done
- **epic:** EPIC-02
- **blocked_by:** (none)
- **created:** 2026-11-09
- **completed:** 2026-11-24
- **summary:** Exponential backoff with jitter so stations do not retry in lockstep after a tower outage.
- **outcome:** Simulated 40-station outage recovers in under 6 minutes with no thundering herd.

### TASK-019 — Store-and-forward queue for offline uplink
- **priority:** high
- **status:** in_progress
- **epic:** EPIC-02
- **blocked_by:** (empty — TASK-018 done)
- **Opened:** 2026-11-10
- **started:** 2026-11-25
- **completed:** (empty)
- **summary:** Persist up to 72 hours of readings in flash and drain them in order once the link returns.
- **outcome:** (filled on completion)

### TASK-020 — Dashboard station map
- **priority:** normal
- **status:** blocked (IN-007)
- **epic:** EPIC-02
- **blocked_by:** IN-007
- **created:** 2026-11-18
- **completed:** (empty)
- **summary:** Map view with one marker per station and latest wind and pressure in a popup.
- **outcome:** (filled on completion)

### TASK-021 — Dashboard historical charts
- **priority:** high
- **status:** in_progress
- **epic:** EPIC-02
- **blocked_by:** (none)
- **created:** 2026-11-18
- **started:** 2026-11-28
- **completed:** (empty)
- **summary:** 24 h and 7 d charts per station with min/max band, using the 10-minute means window from IN-008.
- **outcome:** (filled on completion)

### TASK-022 — Add humidity drift-correction table to firmware config
- **priority:** normal (spawned from TASK-015)
- **status:** open
- **epic:** EPIC-03
- **blocked_by:** (none)
- **created:** 2026-11-17
- **completed:** (empty)
- **summary:** Ship the per-month correction table from TASK-015 as a config blob the firmware can apply.
- **outcome:** (filled on completion)

### TASK-026 — Solar panel derate model
- **priority:** low
- **status:** blocked (TASK-029)
- **epic:** EPIC-03
- **blocked_by:** TASK-029
- **created:** 2026-11-10
- **completed:** (empty)
- **summary:** Model panel output loss from salt film so cleaning intervals can be scheduled.
- **outcome:** (filled on completion)

### TASK-027 — Weekly station health email
- **priority:** low
- **status:** open
- **epic:** EPIC-02
- **blocked_by:** (none)
- **Date opened:** 2026-11-11
- **completed:** (empty)
- **summary:** Monday digest of battery voltage, packet loss and last-seen time per station.

### TASK-028 — Retire legacy CSV export
- **priority:** low
- **status:** open
- **epic:** EPIC-02
- **blocked_by:** (none)
- **created:** 2026-11-11
- **completed:** (empty)
- **summary:** Remove the old CSV endpoint once the dashboard JSON feed covers the same columns.
- **outcome:** (filled on completion)

### TASK-029 — Ingest reference-mast logs into calibration notebook
- **priority:** high
- **status:** in_progress
- **epic:** EPIC-03
- **blocked_by:** (none)
- **created:** 2026-11-12
- **started:** 2026-11-20
- **completed:** (empty)
- **summary:** Parse the harbor reference-mast logs (sample month received by email; full archive pending IN-006).
- **outcome:** (filled on completion)

### TASK-030 — Write EXP-002 protocol for salt-fog test
- **priority:** normal
- **status:** open
- **epic:** EPIC-03
- **blocked_by:** (none)
- **created:** 2026-11-29
- **completed:** (empty)
- **summary:** Written protocol for a 48 h salt-fog chamber run on spare sensor housings.
- **outcome:** (filled on completion)

---

## Completed

_(Items move here temporarily; daily sweep archives them.)_
