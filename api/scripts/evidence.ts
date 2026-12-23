// Phase 8 evidence against the running Docker Compose stack (http://localhost:4000):
//   1. load test of the main read endpoints (autocannon), with the rate limit raised for the run;
//   2. failure handling: Redis stopped -> dashboard falls back to MongoDB (BYPASS);
//      Kafka stopped -> voice commands fail with a clear 503 while ordinary REST keeps working.
// Results are written to docs/report/performance_evidence/*.md. Run: npx tsx scripts/evidence.ts
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import autocannon from 'autocannon';

const API = 'http://localhost:4000/api/v1';
const OUT = path.resolve(__dirname, '../../docs/report/performance_evidence');
const sh = (c: string) => execSync(c, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function call(method: string, p: string, token?: string, body?: unknown) {
  const r = await fetch(API + p, {
    method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, headers: r.headers, body: await r.json().catch(() => ({})) as any };
}

async function login(phone: string, role: 'owner' | 'customer') {
  await call('POST', '/auth/otp/request', undefined, { phone, role });
  for (let i = 0; i < 30; i++) {
    const m = [...sh('docker logs --since 2m awaaz-api-1').matchAll(/\[DEV OTP\] \S*?(\d{3}) -> (\d{6})/g)].filter((x) => x[1] === phone.slice(-3)).pop();
    if (m) {
      const v = await call('POST', '/auth/otp/verify', undefined, { phone, role, code: m[2] });
      if (v.status === 200) return v.body.accessToken as string;
    }
    await sleep(300);
  }
  throw new Error('login failed');
}

async function waitReady(want: (deps: any) => boolean, label: string) {
  for (let i = 0; i < 60; i++) {
    const r = await fetch('http://localhost:4000/ready').then((x) => x.json()).catch(() => null);
    if (r && want(r.deps)) return r;
    await sleep(1000);
  }
  throw new Error(`timeout waiting for ${label}`);
}

async function seed() {
  const phone = `0333${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
  const token = await login(phone, 'owner');
  await call('PUT', '/business/language', token, { language: 'ur' });
  await call('PUT', '/business/name', token, { name: 'Ù„ÙˆÚˆ Ù¹ÛŒØ³Ù¹ Ø³Ù¹ÙˆØ±' });
  const customers = [];
  for (let i = 0; i < 20; i++) customers.push((await call('POST', '/customers', token, { name: `Customer ${i}` })).body);
  for (let i = 0; i < 200; i++) {
    const c = customers[i % customers.length];
    await call('POST', '/invoices', token, { customerId: c._id ?? c.id, items: [{ name: 'item', qty: 1 + (i % 5), unitPrice: 100 + i }] });
  }
  return token;
}

async function load(token: string) {
  const targets = [
    { name: 'GET /dashboard/summary (Redis cache)', path: '/dashboard/summary' },
    { name: 'GET /invoices?limit=20 (aggregate + $lookup)', path: '/invoices?limit=20' },
    { name: 'GET /reports/pending-dues', path: '/reports/pending-dues' },
  ];
  const rows: string[] = [];
  for (const t of targets) {
    const r = await autocannon({ url: API + t.path, connections: 20, duration: 15, headers: { Authorization: `Bearer ${token}` } });
    const non2xx = r.non2xx + r.errors + r.timeouts;
    rows.push(`| ${t.name} | ${r.requests.total} | ${r.requests.average.toFixed(0)} | ${r.latency.p50} | ${r.latency.p97_5 ?? r.latency.p99} | ${r.latency.p99} | ${non2xx} |`);
    console.log(rows.at(-1));
  }
  const cpu = sh('powershell -NoProfile -Command "(Get-CimInstance Win32_Processor).Name"').trim();
  fs.writeFileSync(path.join(OUT, 'load_test.md'), [
    `# Load test (${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC)`, '',
    `autocannon, 20 concurrent connections, 15 s per endpoint, one owner tenant with 20 customers and 200 invoices.`,
    `Stack: docker compose (api, mongo, redis, kafka) on a laptop (${cpu}). Rate limit raised for this run only (RATE_LIMIT_PER_MIN).`, '',
    '| Endpoint | Requests | Req/s (avg) | p50 ms | p97.5 ms | p99 ms | Non-2xx / errors |', '|---|---|---|---|---|---|---|', ...rows, '',
  ].join('\n'));
}

async function failures(token: string) {
  const lines: string[] = [`# Failure handling (${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC)`, ''];
  const row = (what: string, r: { status: number; body: any }, extra = '') =>
    lines.push(`| ${what} | ${r.status} | ${r.body?.error?.code ?? 'ok'} ${extra} |`);

  lines.push('## Redis stopped', '', '| Request | HTTP | Result |', '|---|---|---|');
  sh('docker stop awaaz-redis-1');
  await waitReady((d) => d.redis !== 'up', 'redis down');
  const d1 = await call('GET', '/dashboard/summary', token);
  row('GET /dashboard/summary', d1, `cache=${d1.body?.cache?.sales?.status}/${d1.body?.cache?.dues?.status}, sales=${d1.body?.today?.salesTotal}`);
  row('GET /invoices', await call('GET', '/invoices?limit=5', token));
  sh('docker start awaaz-redis-1');
  await waitReady((d) => d.redis === 'up', 'redis up');
  const d2 = await call('GET', '/dashboard/summary', token);
  row('GET /dashboard/summary after restart', d2, `cache=${d2.body?.cache?.sales?.status}`);

  lines.push('', '## Kafka stopped', '', '| Request | HTTP | Result |', '|---|---|---|');
  sh('docker stop awaaz-kafka-1');
  await sleep(8000);   // the API notices a dead broker on its next publish, not before
  row('POST /voice/commands (text)', await call('POST', '/voice/commands', token, { text: 'How much money is pending?' }));
  const c = await call('POST', '/customers', token, { name: 'Made while Kafka is down' });
  row('POST /customers', c);
  const cust = c.body;
  row('POST /invoices', await call('POST', '/invoices', token, { customerId: cust._id ?? cust.id, items: [{ name: 'tea', qty: 1, unitPrice: 50 }] }));
  row('GET /dashboard/summary', await call('GET', '/dashboard/summary', token));
  sh('docker start awaaz-kafka-1');
  await waitReady((d) => d.kafka === 'up', 'kafka up');
  let again = await call('POST', '/voice/commands', token, { text: 'How much money is pending?' });
  for (let i = 0; i < 12 && again.status === 503; i++) {   // the API reconnects to the broker every 10 s
    await sleep(5000);
    again = await call('POST', '/voice/commands', token, { text: 'How much money is pending?' });
  }
  row('POST /voice/commands after Kafka restart (API reconnected)', again);
  lines.push('', 'Domain events from operations done while Kafka was down are not replayed (publishing is best-effort after commit); the data itself is in MongoDB and the dashboard cache expires by TTL. An outbox table would close this gap (future work).', '');
  fs.writeFileSync(path.join(OUT, 'failure_handling.md'), lines.join('\n'));
  console.log(lines.join('\n'));
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const token = await seed();
  if (!process.argv.includes('--failures-only')) await load(token);
  await failures(token);
})().catch((e) => { console.error(e); process.exit(1); });

