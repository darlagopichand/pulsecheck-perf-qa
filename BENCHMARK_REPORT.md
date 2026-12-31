# PulseCheck Benchmark Report

> **Safety Note:** All benchmarks run exclusively against the self-contained local mock REST API (`mock-api/server.js`) — **never** against third-party public websites.

## Official `k6` Load Test Results (`0 → 10 → 25 VUs`, 25s)

Executed via official **Grafana `k6`** in GitHub Actions CI (run [`52937999092`](https://github.com/darlagopichand/pulsecheck-perf-qa/actions/runs/52937999092), `2026-12-31 09:17:10 UTC`):

| Metric | Baseline (Unoptimized) | Optimized (Indexed + Cached) | Measured Delta |
| --- | :---: | :---: | :---: |
| **p50 (Median) Latency** | `18.37 ms` | **`0.26 ms`** | **`-98.6%`** |
| **Average Latency** | `18.01 ms` | **`0.34 ms`** | **`-98.1%`** |
| **p95 Latency** | `26.13 ms` | **`0.84 ms`** | **`-96.8%`** |
| **p99 Latency** | `26.64 ms` | **`1.43 ms`** | **`-94.6%`** |
| **Max Latency** | `28.72 ms` | **`3.69 ms`** | **`-87.1%`** |
| **Throughput (RPS)** | `415.9 req/s` | **`890.1 req/s`** | **`+114.0%` (2.14×)** |
| **Total Requests** | `10,424` | **`22,272`** | **`+113.7%`** |
| **HTTP Error Rate** | `0.00%` | **`0.00%`** | PASS |
| **Functional Checks** | `100.0%` | **`100.0%`** | PASS |

### Smoke Verification (Optimized, 2 VUs × 10s)
- **Requests:** `401` (`39.6 req/s`)
- **Latency:** p50 `0.30 ms` | p95 `0.80 ms` | p99 `1.35 ms` | max `3.27 ms`
- **Error Rate:** `0.00%` | **Checks Passed:** `100.0%`

### SLA Gate Evaluation (Optimized Mode)
- `http_req_duration p(95) < 100 ms` → **PASS** (`0.84 ms`)
- `http_req_duration p(99) < 200 ms` → **PASS** (`1.43 ms`)
- `http_req_failed rate < 1%` → **PASS** (`0.00%`)
- `http_reqs rate > 50 req/s` → **PASS** (`890.1 req/s`)

---

## Bottleneck Analysis & Optimizations Applied

| Endpoint | Baseline Bottleneck (`PERF_MODE=baseline`) | Optimization Applied (`PERF_MODE=optimized`) |
| --- | --- | --- |
| `GET /products` | Full `O(n)` linear scan + full sort across 5,000 products + `18 ms` unindexed scan delay (`X-Cache: BYPASS`) | Pre-built inverted `Map` index by category + bounded 10s TTL response cache (`X-Cache: HIT/MISS`) |
| `GET /analytics/summary` | Per-request full aggregation across 5,000 products + `25 ms` unindexed `GROUP BY` delay | Cached aggregation payload with targeted prefix invalidation on `POST /orders` |
| `GET /orders` | Linear `orders.filter(o => o.userId === user)` + `12 ms` simulated disk read | Pre-indexed `ordersByUser` `Map` lookup |
| `POST /orders` | Linear `products.find(...)` + `10 ms` write delay | `O(1)` `productById.get(...)` lookup + `analytics:` cache invalidation |

## Local Single-Request Verification (Node.js `v24.12.0`)

Measured directly from `mock-api/server.js` via `X-Response-Time-Ms`:
- `GET /products?category=electronics&page=1&limit=5`:
  - Baseline (`X-Cache: BYPASS`): `33.75 ms` / `29.04 ms`
  - Optimized Cold (`X-Cache: MISS`): `0.32 ms`
  - Optimized Warm (`X-Cache: HIT`): `0.13 ms`

Live interactive dashboard: **https://darlagopichand.github.io/pulsecheck-perf-qa/**
