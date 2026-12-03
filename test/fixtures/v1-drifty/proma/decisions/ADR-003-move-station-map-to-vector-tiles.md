# ADR-003 — Move station map to vector tiles

- **date:** 2026-11-30
- **status:** proposed
- **affects:** TASK-020, IN-007

## Context

The raster tile provider caps free requests per month, and the public dashboard may exceed it. IN-007 asks about hosting scope and budget.

## Options

- **Option A — Stay on raster tiles:** No work, but a monthly cap and a likely paid plan.
- **Option B — Self-hosted vector tiles:** One-time build, static hosting, no per-request cost.

## Decision

Self-hosted vector tiles for the coastal region only.

## Rationale

Static files fit the existing object-storage hosting and remove the recurring cost.

## Consequences

Adds a tile build step; map styling must be written by hand.

## Alternatives Considered

- **Option A — Stay on raster tiles:** Rejected because of the request cap.
