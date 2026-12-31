/**
 * PulseCheck Target Mock REST API
 * ---------------------------------------------------------------------------
 * Self-contained, zero-dependency Node.js HTTP server designed strictly for
 * ethical, reproducible local & CI performance benchmarking.
 *
 * Modes controlled via PERF_MODE env var:
 *   - baseline  : Unindexed O(n) scans, per-request recomputation, simulated
 *                 unoptimized DB I/O latency, no response caching.
 *   - optimized : Pre-built inverted Map indexes, O(1) product lookups, and
 *                 bounded TTL response caching with smart invalidation.
 */

'use strict';

const http = require('http');
const { URL } = require('url');
const crypto = require('crypto');

const PORT = Number(process.env.PORT || 3000);
const PERF_MODE = (process.env.PERF_MODE || 'optimized').toLowerCase() === 'baseline'
  ? 'baseline'
  : 'optimized';
const ERROR_RATE = Math.min(Math.max(Number(process.env.ERROR_RATE || 0), 0), 1);

const CATEGORIES = [
  'electronics',
  'apparel',
  'home',
  'fitness',
  'books',
  'beauty',
  'kitchen',
  'outdoor',
  'gaming',
  'office',
];

const ADJECTIVES = ['Pro', 'Ultra', 'Air', 'Lite', 'Max', 'Prime', 'Eco', 'Smart', 'Classic', 'Turbo'];
const NOUNS = ['Headset', 'Lamp', 'Keyboard', 'Bottle', 'Backpack', 'Speaker', 'Mouse', 'Stand', 'Watch', 'Desk'];

// Seed deterministic catalog of 5,000 products
const PRODUCT_COUNT = 5000;
const products = [];
const productById = new Map();
const productsByCategory = new Map();

for (let i = 1; i <= PRODUCT_COUNT; i += 1) {
  const category = CATEGORIES[i % CATEGORIES.length];
  const adj = ADJECTIVES[i % ADJECTIVES.length];
  const noun = NOUNS[(i * 7) % NOUNS.length];
  const product = {
    id: i,
    sku: `PC-${category.slice(0, 3).toUpperCase()}-${String(i).padStart(5, '0')}`,
    name: `${adj} ${noun} ${i}`,
    category,
    price: Number((9.99 + ((i * 13) % 490)).toFixed(2)),
    stock: (i * 17) % 250,
    rating: Number((3.0 + ((i % 20) * 0.1)).toFixed(1)),
  };
  products.push(product);
  productById.set(product.id, product);
  if (!productsByCategory.has(category)) {
    productsByCategory.set(category, []);
  }
  productsByCategory.get(category).push(product);
}

// Seed orders (bounded growth so repeated load tests stay predictable)
const MAX_ORDERS = 10000;
const orders = [];
const ordersByUser = new Map();
let nextOrderId = 1;

function recordOrder(order) {
  orders.push(order);
  if (!ordersByUser.has(order.userId)) {
    ordersByUser.set(order.userId, []);
  }
  ordersByUser.get(order.userId).push(order);
  if (orders.length > MAX_ORDERS) {
    const removed = orders.shift();
    const userList = ordersByUser.get(removed.userId);
    if (userList && userList.length > 0) {
      userList.shift();
    }
  }
}

for (let i = 0; i < 200; i += 1) {
  recordOrder({
    id: nextOrderId++,
    userId: 'qa_user',
    productId: (i % PRODUCT_COUNT) + 1,
    quantity: (i % 3) + 1,
    total: 49.99,
    status: 'confirmed',
    createdAt: new Date(Date.now() - i * 60000).toISOString(),
  });
}

// TTL Cache for optimized mode
class TTLCache {
  constructor(ttlMs = 10000, maxEntries = 500) {
    this.ttlMs = ttlMs;
    this.maxEntries = maxEntries;
    this.store = new Map();
  }

  get(key) {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return entry.value;
  }

  set(key, value) {
    if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      this.store.delete(oldestKey);
    }
    this.store.set(key, { value, expiresAt: Date.now() + this.ttlMs });
  }

  invalidatePrefix(prefix) {
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) {
        this.store.delete(key);
      }
    }
  }
}

const cache = new TTLCache(10_000, 500);
const DEMO_USER = { username: 'qa_user', password: process.env.DEMO_PASSWORD || 'pulsecheck123' };
const validTokens = new Map();

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'X-Perf-Mode': PERF_MODE,
    ...extraHeaders,
  });
  res.end(body);
}

function parseJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1_000_000) {
        reject(new Error('Payload too large'));
      }
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function getAuthenticatedUser(req) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return validTokens.get(token) || null;
}

function computeAnalyticsSummary() {
  const buckets = {};
  for (let i = 0; i < products.length; i += 1) {
    const p = products[i];
    if (!buckets[p.category]) {
      buckets[p.category] = { count: 0, totalValue: 0, avgRatingSum: 0 };
    }
    const b = buckets[p.category];
    b.count += 1;
    b.totalValue += p.price * p.stock;
    b.avgRatingSum += p.rating;
  }
  const summary = Object.entries(buckets).map(([category, stats]) => ({
    category,
    count: stats.count,
    inventoryValue: Number(stats.totalValue.toFixed(2)),
    avgRating: Number((stats.avgRatingSum / stats.count).toFixed(2)),
  }));
  return {
    mode: PERF_MODE,
    totalProducts: products.length,
    totalOrders: orders.length,
    categories: summary,
  };
}

async function handleRequest(req, res) {
  const start = process.hrtime.bigint();
  const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = parsedUrl.pathname;
  const method = (req.method || 'GET').toUpperCase();

  // Optional fault injection for resilience testing
  if (ERROR_RATE > 0 && pathname !== '/health' && Math.random() < ERROR_RATE) {
    return sendJson(res, 503, { error: 'Simulated transient error' });
  }

  try {
    // 1. Health check
    if (method === 'GET' && pathname === '/health') {
      return sendJson(res, 200, {
        status: 'ok',
        service: 'pulsecheck-mock-api',
        mode: PERF_MODE,
        productsCount: products.length,
        ordersCount: orders.length,
        uptimeSec: Number(process.uptime().toFixed(2)),
      });
    }

    // 2. Authentication
    if (method === 'POST' && pathname === '/auth/login') {
      const body = await parseJsonBody(req);
      if (body.username !== DEMO_USER.username || body.password !== DEMO_USER.password) {
        return sendJson(res, 401, { error: 'Invalid credentials' });
      }
      const token = crypto.randomBytes(16).toString('hex');
      validTokens.set(token, DEMO_USER.username);
      if (validTokens.size > 1000) {
        validTokens.delete(validTokens.keys().next().value);
      }
      return sendJson(res, 200, {
        token,
        tokenType: 'Bearer',
        user: DEMO_USER.username,
      });
    }

    // 3. Product search & pagination
    if (method === 'GET' && pathname === '/products') {
      const category = (parsedUrl.searchParams.get('category') || '').toLowerCase();
      const query = (parsedUrl.searchParams.get('q') || '').toLowerCase();
      const page = Math.max(1, Number(parsedUrl.searchParams.get('page') || 1));
      const limit = Math.min(100, Math.max(1, Number(parsedUrl.searchParams.get('limit') || 20)));

      if (PERF_MODE === 'baseline') {
        // Unoptimized: simulated unindexed DB query + full linear scan + full sort
        await delay(18);
        let filtered = products.filter((p) => {
          const catMatch = !category || p.category === category;
          const qMatch = !query || p.name.toLowerCase().includes(query) || p.sku.toLowerCase().includes(query);
          return catMatch && qMatch;
        });
        filtered = [...filtered].sort((a, b) => b.rating - a.rating || a.price - b.price);
        const offset = (page - 1) * limit;
        const items = filtered.slice(offset, offset + limit);
        const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
        return sendJson(
          res,
          200,
          { mode: PERF_MODE, page, limit, total: filtered.length, items },
          { 'X-Cache': 'BYPASS', 'X-Response-Time-Ms': elapsedMs.toFixed(2) },
        );
      }

      // Optimized: TTL cache + inverted category index
      const cacheKey = `products:${category}:${query}:${page}:${limit}`;
      const cached = cache.get(cacheKey);
      if (cached) {
        const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
        return sendJson(res, 200, cached, {
          'X-Cache': 'HIT',
          'X-Response-Time-Ms': elapsedMs.toFixed(2),
        });
      }

      const sourceList = category ? (productsByCategory.get(category) || []) : products;
      const filtered = query
        ? sourceList.filter(
            (p) => p.name.toLowerCase().includes(query) || p.sku.toLowerCase().includes(query),
          )
        : sourceList;

      const offset = (page - 1) * limit;
      const payload = {
        mode: PERF_MODE,
        page,
        limit,
        total: filtered.length,
        items: filtered.slice(offset, offset + limit),
      };
      cache.set(cacheKey, payload);
      const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
      return sendJson(res, 200, payload, {
        'X-Cache': 'MISS',
        'X-Response-Time-Ms': elapsedMs.toFixed(2),
      });
    }

    // 4. Analytics summary (heavy aggregation endpoint)
    if (method === 'GET' && pathname === '/analytics/summary') {
      if (PERF_MODE === 'baseline') {
        await delay(25);
        const summary = computeAnalyticsSummary();
        return sendJson(res, 200, summary, { 'X-Cache': 'BYPASS' });
      }
      const cacheKey = 'analytics:summary';
      const cached = cache.get(cacheKey);
      if (cached) {
        return sendJson(res, 200, cached, { 'X-Cache': 'HIT' });
      }
      const summary = computeAnalyticsSummary();
      cache.set(cacheKey, summary);
      return sendJson(res, 200, summary, { 'X-Cache': 'MISS' });
    }

    // 5. Orders GET (authenticated)
    if (method === 'GET' && pathname === '/orders') {
      const user = getAuthenticatedUser(req);
      if (!user) return sendJson(res, 401, { error: 'Unauthorized' });

      if (PERF_MODE === 'baseline') {
        await delay(12);
        const userOrders = orders.filter((o) => o.userId === user);
        return sendJson(res, 200, { mode: PERF_MODE, total: userOrders.length, items: userOrders.slice(-20) });
      }

      const userOrders = ordersByUser.get(user) || [];
      return sendJson(res, 200, { mode: PERF_MODE, total: userOrders.length, items: userOrders.slice(-20) });
    }

    // 6. Orders POST (authenticated)
    if (method === 'POST' && pathname === '/orders') {
      const user = getAuthenticatedUser(req);
      if (!user) return sendJson(res, 401, { error: 'Unauthorized' });

      const body = await parseJsonBody(req);
      const productId = Number(body.productId);
      const quantity = Number(body.quantity || 1);
      if (!Number.isInteger(productId) || quantity < 1 || quantity > 50) {
        return sendJson(res, 400, { error: 'Invalid productId or quantity' });
      }

      let product;
      if (PERF_MODE === 'baseline') {
        await delay(10);
        product = products.find((p) => p.id === productId);
      } else {
        product = productById.get(productId);
      }

      if (!product) {
        return sendJson(res, 404, { error: 'Product not found' });
      }

      const newOrder = {
        id: nextOrderId++,
        userId: user,
        productId: product.id,
        quantity,
        total: Number((product.price * quantity).toFixed(2)),
        status: 'confirmed',
        createdAt: new Date().toISOString(),
      };
      recordOrder(newOrder);
      if (PERF_MODE === 'optimized') {
        cache.invalidatePrefix('analytics:');
      }
      return sendJson(res, 201, newOrder);
    }

    return sendJson(res, 404, { error: 'Route not found' });
  } catch (err) {
    return sendJson(res, 400, { error: err.message || 'Bad request' });
  }
}

const server = http.createServer((req, res) => {
  handleRequest(req, res);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[PulseCheck mock-api] Listening on http://127.0.0.1:${PORT} | mode=${PERF_MODE} | products=${PRODUCT_COUNT}`);
});

function shutdown() {
  server.close(() => process.exit(0));
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
