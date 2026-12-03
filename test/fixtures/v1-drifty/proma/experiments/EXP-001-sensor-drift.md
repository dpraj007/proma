# EXP-001 — Humidity sensor drift

Owner: Mara / agent. Started 2026-11-05. Related: TASK-015, TASK-022.

## Setup
- 6 capacitive sensors in a sealed box with saturated NaCl (75 %RH) and K2SO4 (97 %RH) solutions
- Readings logged every 10 min for 5 weeks at 20 C

## Result so far
- Drift about 1.8 %RH per month above 85 %RH
- Below 60 %RH drift is inside the sensor tolerance (+/- 2 %RH)
- Sensor 4 is an outlier (3x drift), suspect a bad batch

## Next
- Repeat with a fresh batch (see EXP-002 for the salt-fog angle)
