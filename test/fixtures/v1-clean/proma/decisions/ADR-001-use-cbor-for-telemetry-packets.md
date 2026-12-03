# ADR-001 — Use CBOR for telemetry packets

- **date:** 2026-11-30
- **status:** accepted
- **affects:** EPIC-02, TASK-012

## Context

Stations uplink over metered LTE and some sit on remote piers with weak signal. Each reading must be small, self-describing enough to evolve, and cheap to decode on both the firmware and the dashboard side. Three attempts at a hand-packed binary layout broke on the first field added.

## Options

- **Option A — Hand-packed binary struct:** Smallest on the wire, but any schema change forces a lockstep firmware and server release.
- **Option B — CBOR:** Compact, schema-light, libraries exist for the MCU and for JavaScript. Slightly larger than a packed struct.
- **Option C — JSON:** Easiest to debug, but roughly 4x larger than CBOR for the same reading.

## Decision

Use CBOR with integer map keys for all telemetry packets.

## Rationale

CBOR keeps readings near 38 bytes while letting new fields be added without breaking old decoders. That matches the evolution and data-cost forces better than a packed struct or JSON.

## Consequences

Firmware needs a small CBOR encoder (about 2 KB flash). The dashboard ingest must decode CBOR. A key registry table must be kept in the schema doc from TASK-012.

## Alternatives Considered

- **Option A — Hand-packed binary struct:** Rejected because every schema change would need a lockstep release.
- **Option C — JSON:** Rejected because of the data cost on metered links.
