import http from 'k6/http';
import { check, sleep } from 'k6';
import { BASE_URL, authenticate } from './config.js';

export const options = {
  vus: 2,
  duration: '10s',
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<150'],
  },
};

export function setup() {
  const token = authenticate();
  return { token };
}

export default function (data) {
  const headers = {
    Authorization: `Bearer ${data.token}`,
    'Content-Type': 'application/json',
  };

  const healthRes = http.get(`${BASE_URL}/health`, { tags: { endpoint: 'health' } });
  check(healthRes, {
    'health is 200': (r) => r.status === 200,
    'health reports ok': (r) => r.json('status') === 'ok',
  });

  const prodRes = http.get(`${BASE_URL}/products?category=electronics&page=1&limit=20`, {
    tags: { endpoint: 'products_search' },
  });
  check(prodRes, {
    'products status 200': (r) => r.status === 200,
    'products list non-empty': (r) => (r.json('items') || []).length > 0,
  });

  const summaryRes = http.get(`${BASE_URL}/analytics/summary`, {
    tags: { endpoint: 'analytics_summary' },
  });
  check(summaryRes, { 'summary status 200': (r) => r.status === 200 });

  const orderRes = http.post(
    `${BASE_URL}/orders`,
    JSON.stringify({ productId: 42, quantity: 1 }),
    { headers, tags: { endpoint: 'orders_create' } },
  );
  check(orderRes, { 'order created 201': (r) => r.status === 201 });

  sleep(0.2);
}
