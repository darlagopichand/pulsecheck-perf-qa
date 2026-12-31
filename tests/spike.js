import http from 'k6/http';
import { check, sleep } from 'k6';
import { BASE_URL, authenticate } from './config.js';

export const options = {
  stages: [
    { duration: '5s', target: 5 },
    { duration: '3s', target: 75 },  // Sudden traffic spike
    { duration: '10s', target: 75 }, // Hold spike
    { duration: '3s', target: 5 },   // Sudden drop / recovery
    { duration: '5s', target: 5 },   // Verify steady recovery
    { duration: '2s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.02'],
    http_req_duration: ['p(95)<250'],
  },
};

export function setup() {
  return { token: authenticate() };
}

export default function (data) {
  const prodRes = http.get(`${BASE_URL}/products?category=fitness&page=1&limit=20`, {
    tags: { endpoint: 'products_search' },
  });
  check(prodRes, { 'spike products 200': (r) => r.status === 200 });

  const sumRes = http.get(`${BASE_URL}/analytics/summary`, {
    tags: { endpoint: 'analytics_summary' },
  });
  check(sumRes, { 'spike summary 200': (r) => r.status === 200 });

  const orderRes = http.get(`${BASE_URL}/orders`, {
    headers: { Authorization: `Bearer ${data.token}` },
    tags: { endpoint: 'orders_list' },
  });
  check(orderRes, { 'spike orders 200': (r) => r.status === 200 });

  sleep(0.1);
}
