import http from 'k6/http';
import { check } from 'k6';

export const BASE_URL = __ENV.BASE_URL || 'http://127.0.0.1:3000';
export const PERF_MODE = __ENV.PERF_MODE || 'optimized';
export const USERNAME = __ENV.DEMO_USER || 'qa_user';
export const PASSWORD = __ENV.DEMO_PASSWORD || 'pulsecheck123';

export const SLA_THRESHOLDS = {
  // Global HTTP reliability & latency SLAs (strict on optimized target)
  http_req_failed: ['rate<0.01'],
  http_req_duration: ['p(95)<100', 'p(99)<200'],
  http_reqs: ['rate>50'],
};

export const RELAXED_STRESS_THRESHOLDS = {
  http_req_failed: ['rate<0.02'],
  http_req_duration: ['p(95)<250'],
};

export const BASELINE_REPORTING_THRESHOLDS = {
  // Keeps baseline runs executing completely so real SLA violations are captured & compared
  http_req_failed: ['rate<0.01'],
};

export function authenticate() {
  const res = http.post(
    `${BASE_URL}/auth/login`,
    JSON.stringify({ username: USERNAME, password: PASSWORD }),
    { headers: { 'Content-Type': 'application/json' }, tags: { endpoint: 'auth_login' } },
  );
  check(res, {
    'auth status is 200': (r) => r.status === 200,
    'auth returns bearer token': (r) => Boolean(r.json('token')),
  });
  return res.json('token');
}
