// Redis dashboard cache: MISS then HIT, event-driven invalidation, tenant-scoped keys, and the
// MongoDB fallback when Redis is unavailable. Timings are written to the evidence folder.
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { app, onboardedOwner } from '../helpers';
import { memoryTransport } from '../../src/platform/bus';
import { getRedis, redisReady } from '../../src/platform/redis';
import { registerConsumers } from '../../src/modules/events/consumers';
import { setCacheClient, resetCacheClient, salesKey, duesKey } from '../../src/modules/reports/dashboardCache';

registerConsumers();
type Owner = Awaited<ReturnType<typeof onboardedOwner>>;
let A: Owner, B: Owner, tidA: string, tidB: string, cust: string;
const evidence: string[] = [];
const summary = (o: Owner) => request(app).get('/api/v1/dashboard/summary').set(o.auth).expect(200);
const note = (label: string, r: request.Response) => {
  evidence.push(`| ${label} | ${r.headers['x-cache']} | ${r.body.cache.sales.ms} | ${r.body.cache.dues.ms} |`);
  return r;
};

beforeAll(async () => {
  getRedis();
  for (let i = 0; i < 50 && !redisReady(); i++) await new Promise((r) => setTimeout(r, 100));
  expect(redisReady()).toBe(true);
  await getRedis().flushdb();   // test database 15 only (REDIS_URL in vitest.config.ts)
  A = await onboardedOwner('Cache Shop A');
  B = await onboardedOwner('Cache Shop B');
  tidA = String((await request(app).get('/api/v1/me').set(A.auth)).body.business.id);
  tidB = String((await request(app).get('/api/v1/me').set(B.auth)).body.business.id);
  cust = (await request(app).post('/api/v1/customers').set(A.auth).send({ name: 'Kamran', phone: '03009998877' }).expect(201)).body._id;
  await request(app).post('/api/v1/invoices').set(A.auth).send({ customerId: cust, items: [{ name: 'Oil', qty: 2, unitPrice: 600 }] }).expect(201);
  await memoryTransport.drain();
});

afterEach(() => resetCacheClient());

describe('dashboard cache', () => {
  it('first request is a MISS (computed from MongoDB and stored), the next is a HIT', async () => {
    await getRedis().del(salesKey(tidA), duesKey(tidA));
    const miss = note('first request', await summary(A));
    expect(miss.headers['x-cache']).toBe('sales=MISS, dues=MISS');
    expect(miss.headers['server-timing']).toMatch(/sales;desc="MISS";dur=/);
    const hit = note('second request', await summary(A));
    expect(hit.headers['x-cache']).toBe('sales=HIT, dues=HIT');
    expect(hit.body.today).toEqual(miss.body.today);
    expect(hit.body.today.salesTotal).toBe(1200);
    expect(hit.body.dues.totalDue).toBe(1200);
  });

  it('uses tenant-scoped keys: business B never sees A\'s cached numbers', async () => {
    expect(await getRedis().exists(salesKey(tidA))).toBe(1);
    const b = await summary(B);
    expect(b.headers['x-cache']).toBe('sales=MISS, dues=MISS');
    expect(b.body.today.salesTotal).toBe(0);
    expect(await getRedis().exists(salesKey(tidB))).toBe(1);
    expect(salesKey(tidA)).toContain(tidA);
  });

  it('is invalidated by events: a payment drops A\'s keys (not B\'s) and the next read is fresh', async () => {
    await summary(A);   // make sure A is cached
    await request(app).post('/api/v1/payments').set(A.auth).send({ customerId: cust, amount: 200 }).expect(201);
    await memoryTransport.drain();   // the awaaz-cache consumer has run
    expect(await getRedis().exists(duesKey(tidA))).toBe(0);
    expect(await getRedis().exists(salesKey(tidB))).toBe(1);
    const fresh = note('after payment.recorded event', await summary(A));
    expect(fresh.headers['x-cache']).toBe('sales=MISS, dues=MISS');
    expect(fresh.body.dues.totalDue).toBe(1000);
    expect(fresh.body.today.paymentsReceived).toBe(200);
    note('repeat', await summary(A));
  });

  it('falls back to MongoDB when Redis is unavailable (BYPASS), with correct numbers', async () => {
    setCacheClient(() => null);
    const r = note('Redis unavailable', await summary(A));
    expect(r.headers['x-cache']).toBe('sales=BYPASS, dues=BYPASS');
    expect(r.body.dues.totalDue).toBe(1000);
  });

  it('records the timings as report evidence', () => {
    const out = path.resolve(__dirname, '../../../docs/report/performance_evidence');
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, 'redis_cache.md'), [
      `# Dashboard cache HIT/MISS (vitest run ${new Date().toISOString()})`, '',
      'Times are measured inside the API (Server-Timing header), local Redis 7.4 and MongoDB 8 in Docker.', '',
      '| Request | X-Cache | Sales tile ms | Dues tile ms |', '|---|---|---|---|', ...evidence, '',
    ].join('\n'));
    expect(evidence.length).toBeGreaterThanOrEqual(4);
  });
});
