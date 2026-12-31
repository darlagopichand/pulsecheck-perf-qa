# PulseCheck: Performance & Load Testing Benchmark Suite

[![PulseCheck CI](https://github.com/darlagopichand/pulsecheck-perf-qa/actions/workflows/perf-ci.yml/badge.svg)](https://github.com/darlagopichand/pulsecheck-perf-qa/actions/workflows/perf-ci.yml)
[![Live Benchmark Dashboard](https://img.shields.io/badge/Live%20Dashboard-GitHub%20Pages-brightgreen)](https://darlagopichand.github.io/pulsecheck-perf-qa/)
![k6](https://img.shields.io/badge/k6-Performance%20Testing-7D64FF?logo=k6&logoColor=white)
![Node.js](https://img.shields.io/badge/Mock%20API-Node.js%20Zero--Dep-339933?logo=node.js&logoColor=white)

A self-contained, ethical **Performance & Load Testing Benchmark Suite** built with **`k6`** and a zero-dependency **Node.js mock REST API** (`mock-api/`). Demonstrates real **before-vs-after** optimization impact by comparing an unindexed, uncached `baseline` API against an indexed, TTL-cached `optimized` API — deploying an automated comparison dashboard live to **GitHub Pages**.

> **Live Dashboard:** https://darlagopichand.github.io/pulsecheck-perf-qa/  
> **Safety Guarantee:** Zero third-party websites are ever load-tested. All traffic targets `http://127.0.0.1:3000`.

---

## Architecture Diagram

```mermaid
flowchart LR
    K6[k6 Test Profiles\nsmoke / load / stress / spike] --> API[Local Mock REST API\n5,000 products + auth + orders]
    API -->|PERF_MODE=baseline| B[Unindexed O(n) Scans\nNo Cache + I/O Latency]
    API -->|PERF_MODE=optimized| O[Map Indexes + TTL Cache\nO(1) Lookups + Invalidation]
    B --> J1[baseline-load.json]
    O --> J2[optimized-load.json]
    J1 --> G[scripts/generate-report.js]
    J2 --> G
    G --> H[dist/index.html\nExecutive Dashboard]
    H --> GP[GitHub Pages Live Site]
```

---

## Test Profiles & SLA Thresholds

| Script | Profile | Virtual Users (VUs) | Duration | Purpose |
| --- | --- | :---: | :---: | --- |
| `tests/smoke.js` | Sanity Check | `2` | `10s` | Confirm all endpoints respond under minimal load |
| `tests/load.js` | Steady Ramp | `0 → 10 → 25 → 0` | `25s` | Primary baseline vs optimized SLA benchmark |
| `tests/stress.js` | Capacity Push | `20 → 50 → 80 → 0` | `50s` | Identify throughput saturation & tail latency |
| `tests/spike.js` | Traffic Burst | `5 → 75 → 5 → 0` | `28s` | Verify graceful recovery after sudden 15× spike |

### Enforced SLA Gate (`tests/config.js`)

| Metric | SLA Threshold |
| --- | :---: |
| **p95 Latency** | `< 100 ms` |
| **p99 Latency** | `< 200 ms` |
| **HTTP Error Rate** | `< 1.00 %` |
| **Throughput** | `> 50 req/s` |

---

## Measured Official `k6` Results (`0 → 10 → 25 VUs`, 25s)

Executed on Ubuntu CI with official Grafana `k6` (run [`52937999092`](https://github.com/darlagopichand/pulsecheck-perf-qa/actions/runs/52937999092)):

| Metric | Baseline (Unoptimized) | Optimized (Indexed + Cached) | Delta |
| --- | :---: | :---: | :---: |
| **p50 (Median) Latency** | `18.37 ms` | **`0.26 ms`** | **`-98.6%`** |
| **p95 Latency** | `26.13 ms` | **`0.84 ms`** | **`-96.8%`** |
| **p99 Latency** | `26.64 ms` | **`1.43 ms`** | **`-94.6%`** |
| **Throughput (RPS)** | `415.9 req/s` | **`890.1 req/s`** | **`+114.0%`** |
| **Total Requests** | `10,424` | **`22,272`** | **`+113.7%`** |
| **Error Rate / Checks** | `0.00%` / `100%` | **`0.00%` / `100%`** | PASS |

See full bottleneck breakdown in [BENCHMARK_REPORT.md](./BENCHMARK_REPORT.md) and the live dashboard at **https://darlagopichand.github.io/pulsecheck-perf-qa/**.

---

## Project Structure

```text
pulsecheck-perf-qa/
├── .github/
│   └── workflows/
│       └── perf-ci.yml                 # Starts mock API, runs k6 (both modes), deploys Pages
├── grafana/
│   └── provisioning/datasources/       # Auto-wired InfluxDB datasource for Grafana
├── mock-api/
│   └── server.js                       # Zero-dep Node HTTP API (baseline vs optimized)
├── scripts/
│   └── generate-report.js              # Builds self-contained HTML dashboard in dist/
├── tests/
│   ├── config.js                       # Shared URL, auth helper, SLA thresholds
│   ├── smoke.js                        # 2 VU sanity verification
│   ├── load.js                         # 0->10->25 VU baseline vs optimized benchmark
│   ├── stress.js                       # Up to 80 VUs capacity stress test
│   └── spike.js                        # 5->75->5 VU sudden burst recovery test
├── docker-compose.yml                  # Optional InfluxDB + Grafana observability stack
├── BENCHMARK_REPORT.md
├── package.json
└── README.md
```

---

## Running Locally

```bash
# 1. Start mock API in baseline or optimized mode
npm run api:baseline
# (or) npm run api:optimized

# 2. Run k6 smoke / load / stress / spike tests in a second terminal
k6 run tests/smoke.js
k6 run --summary-trend-stats="avg,min,med,max,p(90),p(95),p(99)" --summary-export=results/optimized-load.json tests/load.js

# 3. Generate local HTML comparison report
npm run report:build

# Optional: live Grafana + InfluxDB observability stack
docker compose up -d
k6 run --out influxdb=http://localhost:8086/k6 tests/load.js
# Open Grafana at http://localhost:3001
```
