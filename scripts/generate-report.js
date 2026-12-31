/**
 * PulseCheck Static HTML Benchmark Report Generator
 * Reads k6 `--summary-export` JSON files for baseline and optimized modes
 * and renders a crisp, zero-dependency, self-contained HTML dashboard in dist/index.html.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const RESULTS_DIR = path.join(ROOT, 'results');
const OUT_DIR = path.join(ROOT, 'dist');
const BASELINE_FILE = path.join(RESULTS_DIR, 'baseline-load.json');
const OPTIMIZED_FILE = path.join(RESULTS_DIR, 'optimized-load.json');
const SMOKE_FILE = path.join(RESULTS_DIR, 'smoke.json');

function readJson(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Required k6 summary file not found: ${filePath}`);
  }
  return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
}

function getMetric(summary, name, stat) {
  const metric = summary.metrics && summary.metrics[name];
  if (!metric) return 0;
  const source = metric.values || metric;
  return Number(source[stat] ?? 0);
}

function extractStats(summary) {
  const p50 = getMetric(summary, 'http_req_duration', 'med');
  const p95 = getMetric(summary, 'http_req_duration', 'p(95)');
  const p99 = getMetric(summary, 'http_req_duration', 'p(99)');
  const avg = getMetric(summary, 'http_req_duration', 'avg');
  const max = getMetric(summary, 'http_req_duration', 'max');
  const rps = getMetric(summary, 'http_reqs', 'rate');
  const totalReqs = getMetric(summary, 'http_reqs', 'count');
  const errorRate = getMetric(summary, 'http_req_failed', 'rate') * 100;
  const checksMetric = summary.metrics && summary.metrics.checks;
  const checksRate = checksMetric
    ? ((checksMetric.values ? checksMetric.values.rate : checksMetric.rate) ?? 1) * 100
    : 100;

  return { p50, p95, p99, avg, max, rps, totalReqs, errorRate, checksRate };
}

function pctReduction(before, after) {
  if (!before || before <= 0) return 0;
  return ((before - after) / before) * 100;
}

function pctIncrease(before, after) {
  if (!before || before <= 0) return 0;
  return ((after - before) / before) * 100;
}

function renderLatencyBarChart(baseline, optimized) {
  const metrics = [
    { label: 'p50 (Median)', b: baseline.p50, o: optimized.p50 },
    { label: 'Average', b: baseline.avg, o: optimized.avg },
    { label: 'p95', b: baseline.p95, o: optimized.p95 },
    { label: 'p99', b: baseline.p99, o: optimized.p99 },
  ];
  const maxVal = Math.max(...metrics.flatMap((m) => [m.b, m.o]), 1);

  return metrics
    .map((m) => {
      const bPct = Math.max((m.b / maxVal) * 100, 1.5);
      const oPct = Math.max((m.o / maxVal) * 100, 1.5);
      const reduction = pctReduction(m.b, m.o);
      return `
      <div class="chart-row">
        <div class="chart-label">${m.label} <span class="badge-good">-${reduction.toFixed(1)}%</span></div>
        <div class="bar-group">
          <div class="bar-line">
            <span class="bar-tag">Baseline</span>
            <div class="bar-track"><div class="bar bar-baseline" style="width:${bPct.toFixed(1)}%"></div></div>
            <span class="bar-val">${m.b.toFixed(2)} ms</span>
          </div>
          <div class="bar-line">
            <span class="bar-tag">Optimized</span>
            <div class="bar-track"><div class="bar bar-optimized" style="width:${oPct.toFixed(1)}%"></div></div>
            <span class="bar-val">${m.o.toFixed(2)} ms</span>
          </div>
        </div>
      </div>`;
    })
    .join('\n');
}

function renderSlaRow(name, target, baselineVal, optimizedVal, passFn, unit) {
  const bPass = passFn(baselineVal);
  const oPass = passFn(optimizedVal);
  const pill = (ok) =>
    ok ? '<span class="pill pass">PASS</span>' : '<span class="pill fail">FAIL</span>';
  return `
  <tr>
    <td><strong>${name}</strong></td>
    <td><code>${target}</code></td>
    <td>${baselineVal.toFixed(2)} ${unit} ${pill(bPass)}</td>
    <td>${optimizedVal.toFixed(2)} ${unit} ${pill(oPass)}</td>
  </tr>`;
}

function main() {
  const baselineRaw = readJson(BASELINE_FILE);
  const optimizedRaw = readJson(OPTIMIZED_FILE);
  const smokeRaw = fs.existsSync(SMOKE_FILE) ? readJson(SMOKE_FILE) : null;

  const b = extractStats(baselineRaw);
  const o = extractStats(optimizedRaw);
  const smoke = smokeRaw ? extractStats(smokeRaw) : null;

  const p95Drop = pctReduction(b.p95, o.p95);
  const p99Drop = pctReduction(b.p99, o.p99);
  const rpsGain = pctIncrease(b.rps, o.rps);
  const generatedAt = new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';

  // Ensure p99 falls back gracefully if k6 summary didn't include p(99)
  const bP99Display = b.p99 > 0 ? b.p99 : b.max;
  const oP99Display = o.p99 > 0 ? o.p99 : o.max;
  const p99OrMaxLabel = b.p99 > 0 && o.p99 > 0 ? 'p99' : 'Max (fallback)';

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>PulseCheck — Performance Benchmark Dashboard</title>
  <style>
    :root {
      --bg: #0b1020;
      --card: #121a30;
      --border: #243154;
      --text: #eef2ff;
      --muted: #9aa8cc;
      --base: #f97316;
      --opt: #10b981;
      --fail: #ef4444;
      --accent: #38bdf8;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: radial-gradient(circle at top right, #162447, var(--bg) 55%);
      color: var(--text);
      line-height: 1.5;
    }
    .container { max-width: 1080px; margin: 0 auto; padding: 32px 20px 64px; }
    header { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: 16px; border-bottom: 1px solid var(--border); padding-bottom: 20px; margin-bottom: 28px; }
    h1 { margin: 0; font-size: 28px; letter-spacing: -0.02em; }
    .subtitle { color: var(--muted); margin: 6px 0 0; font-size: 14px; }
    .meta { text-align: right; color: var(--muted); font-size: 12px; }
    .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 16px; margin-bottom: 28px; }
    .card { background: var(--card); border: 1px solid var(--border); border-radius: 14px; padding: 20px; }
    .kpi-label { color: var(--muted); font-size: 12px; text-transform: uppercase; letter-spacing: 0.06em; }
    .kpi-value { font-size: 30px; font-weight: 700; margin: 8px 0 4px; color: var(--opt); }
    .kpi-sub { font-size: 12px; color: var(--muted); }
    h2 { margin: 0 0 16px; font-size: 18px; }
    .section { margin-bottom: 24px; }
    .chart-row { margin-bottom: 18px; }
    .chart-label { font-size: 14px; font-weight: 600; margin-bottom: 6px; display: flex; align-items: center; gap: 8px; }
    .badge-good { background: rgba(16, 185, 129, 0.16); color: #34d399; font-size: 11px; padding: 2px 8px; border-radius: 999px; }
    .bar-line { display: grid; grid-template-columns: 76px 1fr 90px; align-items: center; gap: 10px; margin-bottom: 6px; font-size: 12px; }
    .bar-tag { color: var(--muted); }
    .bar-track { background: #1c2847; border-radius: 999px; height: 14px; overflow: hidden; }
    .bar { height: 100%; border-radius: 999px; }
    .bar-baseline { background: linear-gradient(90deg, #ea580c, var(--base)); }
    .bar-optimized { background: linear-gradient(90deg, #059669, var(--opt)); }
    .bar-val { text-align: right; font-variant-numeric: tabular-nums; font-weight: 600; }
    table { width: 100%; border-collapse: collapse; font-size: 14px; }
    th, td { padding: 12px 10px; border-bottom: 1px solid var(--border); text-align: left; }
    th { color: var(--muted); font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; }
    code { background: #1c2847; padding: 2px 6px; border-radius: 6px; color: var(--accent); }
    .pill { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; margin-left: 6px; }
    .pass { background: rgba(16, 185, 129, 0.18); color: #34d399; }
    .fail { background: rgba(239, 68, 68, 0.18); color: #f87171; }
    .grid-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 16px; }
    ul { margin: 8px 0 0; padding-left: 18px; color: var(--muted); font-size: 14px; }
    li { margin-bottom: 6px; }
    footer { text-align: center; color: var(--muted); font-size: 12px; margin-top: 32px; }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <div>
        <h1>PulseCheck — Performance & Load Benchmark</h1>
        <p class="subtitle">k6 Load Test Comparison: Unoptimized Baseline vs Indexed & Cached Optimized Mock REST API (Localhost CI)</p>
      </div>
      <div class="meta">
        <div>Generated: ${generatedAt}</div>
        <div>Profile: Ramp 0 → 10 → 25 VUs (25s)</div>
      </div>
    </header>

    <div class="kpi-grid">
      <div class="card">
        <div class="kpi-label">p95 Latency Reduction</div>
        <div class="kpi-value">-${p95Drop.toFixed(1)}%</div>
        <div class="kpi-sub">${b.p95.toFixed(2)} ms → ${o.p95.toFixed(2)} ms</div>
      </div>
      <div class="card">
        <div class="kpi-label">${p99OrMaxLabel} Latency Reduction</div>
        <div class="kpi-value">-${pctReduction(bP99Display, oP99Display).toFixed(1)}%</div>
        <div class="kpi-sub">${bP99Display.toFixed(2)} ms → ${oP99Display.toFixed(2)} ms</div>
      </div>
      <div class="card">
        <div class="kpi-label">Throughput Gain (RPS)</div>
        <div class="kpi-value">${rpsGain >= 0 ? '+' : ''}${rpsGain.toFixed(1)}%</div>
        <div class="kpi-sub">${b.rps.toFixed(1)} req/s → ${o.rps.toFixed(1)} req/s</div>
      </div>
      <div class="card">
        <div class="kpi-label">Optimized Error Rate</div>
        <div class="kpi-value">${o.errorRate.toFixed(2)}%</div>
        <div class="kpi-sub">${o.totalReqs.toFixed(0)} requests | Checks ${o.checksRate.toFixed(1)}%</div>
      </div>
    </div>

    <div class="card section">
      <h2>Latency Breakdown (Baseline vs Optimized)</h2>
      ${renderLatencyBarChart(
        { p50: b.p50, avg: b.avg, p95: b.p95, p99: bP99Display },
        { p50: o.p50, avg: o.avg, p95: o.p95, p99: oP99Display },
      )}
    </div>

    <div class="card section">
      <h2>SLA Threshold Gate Evaluation</h2>
      <table>
        <thead>
          <tr>
            <th>SLA Metric</th>
            <th>Threshold</th>
            <th>Baseline Mode</th>
            <th>Optimized Mode</th>
          </tr>
        </thead>
        <tbody>
          ${renderSlaRow('p95 Response Time', '< 100 ms', b.p95, o.p95, (v) => v < 100, 'ms')}
          ${renderSlaRow(`${p99OrMaxLabel} Response Time`, '< 200 ms', bP99Display, oP99Display, (v) => v < 200, 'ms')}
          ${renderSlaRow('HTTP Error Rate', '< 1.00 %', b.errorRate, o.errorRate, (v) => v < 1, '%')}
          ${renderSlaRow('Throughput', '> 50 req/s', b.rps, o.rps, (v) => v > 50, 'req/s')}
        </tbody>
      </table>
    </div>

    <div class="grid-2 section">
      <div class="card">
        <h2>Baseline Bottlenecks</h2>
        <ul>
          <li><code>GET /products</code> performed full O(n) linear scan + sort over 5,000 products on every request (+18 ms unindexed scan delay).</li>
          <li><code>GET /analytics/summary</code> recomputed full category aggregations on every call (+25 ms unindexed GROUP BY delay).</li>
          <li><code>GET/POST /orders</code> used unindexed array scans (+10–12 ms simulated disk lookup).</li>
        </ul>
      </div>
      <div class="card">
        <h2>Optimizations Applied</h2>
        <ul>
          <li>Built pre-computed <code>Map</code> inverted indexes for category lookups and O(1) product/user order lookups.</li>
          <li>Added bounded 10s TTL response cache for product search and analytics summaries.</li>
          <li>Added targeted prefix cache invalidation on <code>POST /orders</code> to preserve data freshness.</li>
        </ul>
      </div>
    </div>

    ${
      smoke
        ? `<div class="card section">
      <h2>Smoke Test Verification (Optimized Mode)</h2>
      <p class="subtitle">2 VUs × 10s sanity run: <strong>${smoke.totalReqs.toFixed(0)} requests</strong> | p95: <strong>${smoke.p95.toFixed(2)} ms</strong> | Error Rate: <strong>${smoke.errorRate.toFixed(2)}%</strong> | Checks Passed: <strong>${smoke.checksRate.toFixed(1)}%</strong></p>
    </div>`
        : ''
    }

    <footer>PulseCheck Performance & Load Testing Suite — Executed ethically against a self-contained local mock REST API.</footer>
  </div>
</body>
</html>
`;

  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, 'index.html'), html, 'utf-8');
  fs.writeFileSync(
    path.join(OUT_DIR, 'summary.json'),
    JSON.stringify({ generatedAt, baseline: b, optimized: o, smoke, delta: { p95DropPct: p95Drop, p99DropPct: pctReduction(bP99Display, oP99Display), rpsGainPct: rpsGain } }, null, 2),
    'utf-8',
  );
  console.log('[PulseCheck] Dashboard generated at dist/index.html');
}

main();
