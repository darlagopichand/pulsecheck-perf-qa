import http from 'k6/http';
import { check, group, sleep } from 'k6';
import {
  BASE_URL,
  PERF_MODE,
  SLA_THRESHOLDS,
  BASELINE_REPORTING_THRESHOLDS,
  authenticate,
} from './config.js';

const CATEGORIES = ['electronics', 'apparel', 'home', 'fitness', 'kitchen'];

export const options = {
  stages: [
    { duration: '5s', target: 10 },  // Ramp up
    { duration: '15s', target: 25 }, // Sustained load
    { duration: '5s', target: 0 },   // Ramp down
  ],
  thresholds: PERF_MODE === 'baseline' ? BASELINE_REPORTING_THRESHOLDS : SLA_THRESHOLDS,
};

export function setup() {
  const token = authenticate();
  return { token };
}

export default function (data) {
  const authHeaders = {
    Authorization: `Bearer ${data.token}`,
    'Content-Type': 'application/json',
  };
  const category = CATEGORIES[(__VU + __ITER) % CATEGORIES.length];

  group('Catalog Search & Pagination', () => {
    const res = http.get(`${BASE_URL}/products?category=${category}&page=1&limit=20`, {
      tags: { endpoint: 'products_search' },
    });
    check(res, {
      'GET /products 200': (r) => r.status === 200,
      'returns <= 20 items': (r) => (r.json('items') || []).length <= 20,
    });
  });

  group('Analytics Aggregation', () => {
    const res = http.get(`${BASE_URL}/analytics/summary`, {
      tags: { endpoint: 'analytics_summary' },
    });
    check(res, {
      'GET /analytics/summary 200': (r) => r.status === 200,
      '10 categories returned': (r) => (r.json('categories') || []).length === 10,
    });
  });

  group('Authenticated Orders Flow', () => {
    const listRes = http.get(`${BASE_URL}/orders`, {
      headers: authHeaders,
      tags: { endpoint: 'orders_list' },
    });
    check(listRes, { 'GET /orders 200': (r) => r.status === 200 });

    if (__ITER % 3 === 0) {
      const productId = ((__VU * 31 + __ITER) % 5000) + 1;
      const createRes = http.post(
        `${BASE_URL}/orders`,
        JSON.stringify({ productId, quantity: 1 }),
        { headers: authHeaders, tags: { endpoint: 'orders_create' } },
      );
      check(createRes, { 'POST /orders 201': (r) => r.status === 201 });
    }
  });

  sleep(0.05);
}
