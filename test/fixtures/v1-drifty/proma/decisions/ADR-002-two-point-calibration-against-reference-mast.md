# ADR-002 — Two-point calibration against reference mast

- **date:** 2026-11-14
- **status:** accepted (revisit in Q1)
- **affects:** EPIC-03, TASK-017

## Context

Each station barometer and anemometer needs an offset fit. The harbor reference mast is the only trusted source, and its logs arrive in monthly batches.

## Options

- **Option A — Single offset:** Quick, but ignores slope error.
- **Option B — Two-point fit:** Offset and slope from a low and a high reference condition.

## Decision

Use a two-point fit per station per sensor.

## Rationale

Slope error is visible in the pressure data; a single offset leaves 0.6 hPa residual.

## Consequences

Needs reference data spanning a pressure range. Revisit once a full quarter of logs exists.

## Alternatives Considered

- **Option A — Single offset:** Rejected because of the residual slope error.
