// Event-driven features on the in-process bus (same consume() wrapper as Kafka): idempotency,
// retry, dead-letter topic, tenant context, notifications, audit log, customer portal, and the
// rule that REST keeps working when the broker is down.
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import crypto from 'node:crypto';
import request from 'supertest';
import mongoose from 'mongoose';
import { app, login, onboardedOwner, newPhone, e164 } from '../helpers';
import { TOPICS, consume, memoryTransport, setTransport, type BusMessage, type DeadLetter, type Transport } from '../../src/platform/bus';
import { getContext, runWithTenant } from '../../src/platform/context';
import { ProcessedEvent } from '../../src/platform/processedEvent.model';
import { registerConsumers } from '../../src/modules/events/consumers';
import { Notification } from '../../src/modules/notifications/notification.module';
import { AuditLog } from '../../src/modules/audit/audit.module';

registerConsumers();

const message = (tenantId: string, type = 'test.event'): BusMessage => ({
  eventId: crypto.randomUUID(), type, tenantId, requestId: 'test', occurredAt: new Date().toISOString(), version: 1, payload: { n: 1 },
});
const fakeTenant = () => new mongoose.Types.ObjectId().toString();
const group = () => `test-${crypto.randomUUID().slice(0, 8)}`;

afterEach(() => setTransport(memoryTransport));

describe('consumer reliability (consume wrapper)', () => {
  it('is idempotent: the same event delivered twice is handled once', async () => {
    const g = group(); let calls = 0;
    consume(TOPICS.dlq, g, async () => { calls++; });
    const m = message(fakeTenant());
    await memoryTransport.publish(TOPICS.dlq, m);
    await memoryTransport.drain();
    await memoryTransport.publish(TOPICS.dlq, m);   // redelivery, as after a crash or rebalance
    await memoryTransport.drain();
    expect(calls).toBe(1);
    expect(await ProcessedEvent.countDocuments({ group: g, eventId: m.eventId })).toBe(1);
  });

  it('retries a failing handler with backoff and records the attempts', async () => {
    const g = group(); let calls = 0;
    consume(TOPICS.dlq, g, async () => { calls++; if (calls < 3) throw new Error('transient'); });
    const m = message(fakeTenant());
    await memoryTransport.publish(TOPICS.dlq, m);
    await memoryTransport.drain();
    expect(calls).toBe(3);
    expect(await ProcessedEvent.findOne({ group: g, eventId: m.eventId }).lean()).toMatchObject({ outcome: 'done', attempts: 3 });
  });

  it('sends a message that keeps failing to the dead-letter topic, with the error', async () => {
    const g = group(); const dead: DeadLetter[] = [];
    // Listen on the DLQ with a raw transport subscription (no wrapper) to see exactly what arrives.
    memoryTransport.subscribe(TOPICS.dlq, group(), async (m) => { if (m.type === 'dead-letter') dead.push(m.payload as unknown as DeadLetter); });
    consume(TOPICS.interpreted, g, async () => { throw new Error('database said no'); });
    const m = message(fakeTenant());
    await memoryTransport.publish(TOPICS.interpreted, m);
    await memoryTransport.drain();
    const mine = dead.filter((d) => d.message.eventId === m.eventId);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ originalTopic: TOPICS.interpreted, group: g, error: 'database said no', attempts: 3 });
    expect(await ProcessedEvent.findOne({ group: g, eventId: m.eventId }).lean()).toMatchObject({ outcome: 'dead-lettered' });
  });

  it('runs each handler in the tenant context taken from the message key, not from the payload', async () => {
    const g = group(); const seen: (string | undefined)[] = [];
    consume(TOPICS.dlq, g, async () => { seen.push(getContext()?.tenantId); });
    const tid = fakeTenant();
    await memoryTransport.publish(TOPICS.dlq, { ...message(tid), payload: { tenantId: 'attacker-chosen' } });
    await memoryTransport.drain();
    expect(seen).toEqual([tid]);
  });
});

describe('notifications, audit log and customer portal', () => {
  type Owner = Awaited<ReturnType<typeof onboardedOwner>>;
  let A: Owner, B: Owner, phone: string, custA: string;
  const asOwner = (o: Owner) => ({
    get: (u: string) => request(app).get(u).set(o.auth),
    post: (u: string, b: object) => request(app).post(u).set(o.auth).send(b),
  });

  beforeAll(async () => {
    A = await onboardedOwner('Bilal Kiryana');
    B = await onboardedOwner('Other Shop');
    phone = newPhone();
    custA = (await asOwner(A).post('/api/v1/customers', { name: 'Nida', phone }).expect(201)).body._id;
    const custB = (await asOwner(B).post('/api/v1/customers', { name: 'Someone', phone: newPhone() }).expect(201)).body._id;
    await asOwner(A).post('/api/v1/invoices', { customerId: custA, items: [{ name: 'Rice 5kg', qty: 1, unitPrice: 1500 }] }).expect(201);
    await asOwner(B).post('/api/v1/invoices', { customerId: custB, items: [{ name: 'Tea', qty: 1, unitPrice: 400 }] }).expect(201);
    await asOwner(A).post('/api/v1/payments', { customerId: custA, amount: 500 }).expect(201);
    await asOwner(A).post('/api/v1/reminders', { customerId: custA }).expect(201);
    await memoryTransport.drain();
  });

  it('creates one simulated notification per customer-facing event', async () => {
    const tid = String((await asOwner(A).get('/api/v1/me').expect(200)).body.business.id);
    const rows = await runWithTenant(tid, 't', () => Notification.find({}).sort({ createdAt: 1 }).lean().exec());   // exec() inside the context
    expect(rows.map((n) => n.type)).toEqual(['invoice.created', 'payment.recorded', 'reminder.sent']);
    expect(rows[0]).toMatchObject({ customerPhone: e164(phone), businessName: 'Bilal Kiryana', amount: 1500 });
  });

  it('writes the audit log for domain events, readable by the owner only for their business', async () => {
    const a = await asOwner(A).get('/api/v1/audit?limit=100').expect(200);
    const types = a.body.entries.map((e: { type: string }) => e.type);
    expect(types).toEqual(expect.arrayContaining(['invoice.created', 'payment.recorded', 'reminder.sent']));
    const b = await asOwner(B).get('/api/v1/audit?limit=100').expect(200);
    expect(b.body.entries.filter((e: { type: string }) => e.type === 'payment.recorded')).toHaveLength(0);
    expect(await AuditLog.collection.countDocuments({ type: 'invoice.created' })).toBeGreaterThanOrEqual(2);
  });

  it('shows the customer their invoices, payments, reminders and notifications, and nothing else', async () => {
    const c = await login('customer', phone);
    const auth = { Authorization: `Bearer ${c.accessToken}` };
    const inv = await request(app).get('/api/v1/portal/invoices').set(auth).expect(200);
    expect(inv.body.invoices).toHaveLength(1);
    expect(inv.body.invoices[0]).toMatchObject({ businessName: 'Bilal Kiryana', total: 1500, paid: 500, balance: 1000, status: 'partly_paid' });
    expect(inv.body.invoices[0].tenantId).toBeUndefined();
    const pay = await request(app).get('/api/v1/portal/payments').set(auth).expect(200);
    expect(pay.body.payments).toHaveLength(1);
    const rem = await request(app).get('/api/v1/portal/reminders').set(auth).expect(200);
    expect(rem.body.reminders[0]).toMatchObject({ amountDue: 1000 });
    const n = await request(app).get('/api/v1/portal/notifications').set(auth).expect(200);
    expect(n.body.unread).toBe(3);
    await request(app).post('/api/v1/portal/notifications/read').set(auth).send({}).expect(200);
    expect((await request(app).get('/api/v1/portal/notifications').set(auth)).body.unread).toBe(0);
  });

  it("isolates customers: another customer's invoice id is not found", async () => {
    const mine = (await request(app).get('/api/v1/portal/invoices').set({ Authorization: `Bearer ${(await login('customer', phone)).accessToken}` })).body.invoices[0]._id;
    const other = await login('customer');
    const auth = { Authorization: `Bearer ${other.accessToken}` };
    expect((await request(app).get('/api/v1/portal/invoices').set(auth).expect(200)).body.invoices).toHaveLength(0);
    await request(app).get(`/api/v1/portal/invoices/${mine}`).set(auth).expect(404);
  });

  it('keeps the roles apart: owners cannot use the portal, customers cannot use owner APIs', async () => {
    await asOwner(A).get('/api/v1/portal/invoices').expect(403);
    const c = await login('customer', phone);
    await request(app).get('/api/v1/invoices').set({ Authorization: `Bearer ${c.accessToken}` }).expect(403);
    await request(app).get('/api/v1/audit').set({ Authorization: `Bearer ${c.accessToken}` }).expect(403);
  });
});

describe('broker unavailable', () => {
  const down: Transport = {
    async publish() { throw Object.assign(new Error('The message broker is not available'), { status: 503, code: 'KAFKA_UNAVAILABLE' }); },
    subscribe() { /* nothing */ },
  };

  it('ordinary REST operations still succeed; the event is just not published', async () => {
    const o = await onboardedOwner('Offline Shop');
    const cust = (await request(app).post('/api/v1/customers').set(o.auth).send({ name: 'Ali', phone: '03008887766' }).expect(201)).body._id;
    setTransport(down);
    const r = await request(app).post('/api/v1/invoices').set(o.auth).send({ customerId: cust, items: [{ name: 'Soap', qty: 2, unitPrice: 60 }] }).expect(201);
    expect(r.body.total).toBe(120);
  });

  it('voice commands fail with a clear 503 instead of hanging', async () => {
    const o = await onboardedOwner('Offline Voice');
    setTransport(down);
    const r = await request(app).post('/api/v1/voice/commands').set(o.auth).send({ english: 'Ali paid 100' }).expect(503);
    expect(r.body.error.code).toBe('VOICE_UNAVAILABLE');
  });
});
