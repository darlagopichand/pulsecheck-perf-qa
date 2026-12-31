# PulseCheck Benchmark Report

> **Safety Note:** All benchmarks run exclusively against the self-contained local mock REST API (`mock-api/server.js`) — **never** against third-party public websites.

## Architecture & Optimization Changes

| Endpoint | Baseline (`PERF_MODE=baseline`) | Optimized (`PERF_MODE=optimized`) |
| --- | --- | --- |
| `GET /products` | Full `O(n)` linear scan + full sort across 5,000 products + `18 ms` unindexed scan delay (`X-Cache: BYPASS`) | Pre-built inverted `Map` index by category + bounded 10s TTL response cache (`X-Cache: HIT/MISS`) |
| `GET /analytics/summary` | Per-request full aggregation across 5,000 products + `25 ms` unindexed `GROUP BY` delay | Cached aggregation payload with targeted prefix invalidation on `POST /orders` |
| `GET /orders` | Linear `orders.filter(o => o.userId === user)` + `12 ms` simulated disk read | Pre-indexed `ordersByUser` `Map` lookup |
| `POST /orders` | Linear `products.find(...)` + `10 ms` write delay | `O(1)` `productById.get(...)` lookup + `analytics:` cache invalidation |

## Local Single-Request Verification (Node.js `v24.12.0`)

Measured directly from `mock-api/server.js` via `X-Response-Time-Ms` header:

| Endpoint | Baseline (`X-Cache: BYPASS`) | Optimized Cold (`X-Cache: MISS`) | Optimized Warm (`X-Cache: HIT`) |
| --- | :---: | :---: | :---: |
| `GET /products?category=electronics&page=1&limit=5` | `33.75 ms` / `29.04 ms` | `0.32 ms` | `0.13 ms` |

## Official `k6` Load Test Results (GitHub Actions CI)

Full 25-second ramp (`0 → 10 → 25 VUs`) metrics will be updated immediately after the first `k6` CI benchmark run completes.
See the live auto-generated dashboard at: **https://darlagopichand.github.io/pulsecheck-perf-qa/**
