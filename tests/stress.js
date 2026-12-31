import http from 'k6/http';
import { check, sleep } from 'k6';
import { BASE_URL, RELAXED_STRESS_THRESHOLDS, authenticate } from './config.js';

export const options = {
  stages: [
    { duration: '10s', target: 20 },
    { duration: '15s', target: 50 },
    { duration: '15s', target: 80 },
    { duration: '10s', target: 0 },
  ],
  thresholds: RELAXED_STRESS_THRESHOLDS,
};

export function setup() {
  return { token: authenticate() };
}

export default function (data) {
  const headers = { Authorization: `Bearer ${data.token}` };
  const responses = http.batch([
    ['GET', `${BASE_URL}/products?category=gaming&page=1&limit=20`, null, { tags: { endpoint: 'products_search' } }],
    ['GET', `${BASE_URL}/analytics/summary`, null, { tags: { endpoint: 'analytics_summary' } }],
    ['GET', `${BASE_URL}/orders`, null, { headers, tags: { endpoint: 'orders_list' } }],
  ]);

  for (const res of responses) {
    check(res, { 'status is 200': (r) => r.status === 200 });
  }
  sleep(0.1);
}
