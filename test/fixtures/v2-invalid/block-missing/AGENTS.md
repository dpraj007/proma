# Lighthouse

Firmware and telemetry for a small network of coastal weather stations.

## Build
- `make firmware` builds the station image; `make test` runs the host-side tests.
- Station code is C99; tooling is Python 3.11.


## Style
- Keep sensor drivers free of heap allocation.
- Every uplink message is versioned; never change a frame without bumping it.
