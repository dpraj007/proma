# ADR-001 — Use CBOR for telemetry packets

- **date:** 2026-10-02
- **status:** accepted
- **affects:** EPIC-02

## Context

Stations uplink over metered LTE. Readings must be compact and extensible; a hand-packed layout broke on the first added field.

## Options

- **Option A — Packed struct:** Smallest, but lockstep releases.
- **Option B — CBOR:** Compact and schema-light with MCU and JS libraries.

## Decision

Use CBOR with integer map keys.

## Rationale

About 38 bytes per reading while still allowing new fields.

## Consequences

About 2 KB of flash for the encoder; dashboard ingest must decode CBOR.

## Alternatives Considered

- **Option A — Packed struct:** Rejected because every schema change needs a lockstep release.
