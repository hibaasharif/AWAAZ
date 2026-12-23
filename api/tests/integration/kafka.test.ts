// Against the real Kafka broker from docker-compose (localhost:29092): topics and partitions,
// tenant id as the message key, independent consumer groups, idempotency on redelivery, and the
// dead-letter topic. Each run uses fresh consumer-group names so old offsets do not interfere.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { Kafka, logLevel, type Consumer } from 'kafkajs';
import { KafkaTransport } from '../../src/platform/kafka';
import { TOPICS, consume, publish, setTransport, memoryTransport, type BusMessage, type DeadLetter } from '../../src/platform/bus';
import { runWithTenant } from '../../src/platform/context';
import { config } from '../../src/config';

const run = crypto.randomUUID().slice(0, 8);
const tenantA = new mongoose.Types.ObjectId().toString();
const tenantB = new mongoose.Types.ObjectId().toString();
const received: Record<string, BusMessage[]> = { one: [], two: [] };
let failingCalls = 0;
const dlqSeen: { key: string; dead: DeadLetter }[] = [];
const rawKeys: { key: string; eventId: string; partition: number }[] = [];

const kt = new KafkaTransport(config.kafkaBrokers, `awaaz-test-${run}`);
const raw = new Kafka({ clientId: `awaaz-test-raw-${run}`, brokers: config.kafkaBrokers, logLevel: logLevel.NOTHING });
let rawConsumer: Consumer;
const until = async (cond: () => boolean, ms = 20000) => {
  const end = Date.now() + ms;
  while (!cond() && Date.now() < end) await new Promise((r) => setTimeout(r, 100));
};

// Consumers start from the earliest uncommitted offset, so fresh groups also see messages from earlier
// runs; only this run's tenants count.
const mine = (m: BusMessage) => m.type.startsWith('kt.') && (m.tenantId === tenantA || m.tenantId === tenantB);

beforeAll(async () => {
  setTransport(kt);
  consume(TOPICS.domain, `test-one-${run}`, async (m) => { if (mine(m)) received.one.push(m); });
  consume(TOPICS.domain, `test-two-${run}`, async (m) => { if (mine(m)) received.two.push(m); });
  consume(TOPICS.interpreted, `test-fail-${run}`, async (m) => { if (m.type === 'kt.poison' && mine(m)) { failingCalls++; throw new Error('poison message'); } });
  await kt.start();
  // A plain kafkajs consumer to look at the raw records: keys, partitions, dead letters.
  rawConsumer = raw.consumer({ groupId: `test-raw-${run}` });
  const joined = new Promise<void>((r) => rawConsumer.on(rawConsumer.events.GROUP_JOIN, () => r()));
  await rawConsumer.connect();
  await rawConsumer.subscribe({ topics: [TOPICS.domain, TOPICS.dlq], fromBeginning: false });
  await rawConsumer.run({
    eachMessage: async ({ topic, partition, message }) => {
      const m = JSON.parse(String(message.value)) as BusMessage;
      if (topic === TOPICS.dlq) dlqSeen.push({ key: String(message.key), dead: m.payload as unknown as DeadLetter });
      else if (m.type.startsWith('kt.')) rawKeys.push({ key: String(message.key), eventId: m.eventId, partition });
    },
  });
  await Promise.all([kt.ready(), joined]);
}, 90_000);

afterAll(async () => {
  await rawConsumer?.disconnect();
  await kt.stop();
  setTransport(memoryTransport);
}, 30_000);

describe('Kafka transport (real broker)', () => {
  it('has created every topic, with the configured partitions', async () => {
    const admin = raw.admin();
    await admin.connect();
    const meta = await admin.fetchTopicMetadata({ topics: Object.values(TOPICS) });
    await admin.disconnect();
    expect(meta.topics.map((t) => t.name).sort()).toEqual(Object.values(TOPICS).sort());
    for (const t of meta.topics) expect(t.partitions.length).toBe(config.KAFKA_PARTITIONS);
  });

  it('keys every message by tenant id; one tenant always lands on the same partition', async () => {
    for (let i = 0; i < 3; i++) {
      await runWithTenant(tenantA, 't', () => publish(TOPICS.domain, 'kt.order', { i }));
      await runWithTenant(tenantB, 't', () => publish(TOPICS.domain, 'kt.order', { i }));
    }
    await until(() => rawKeys.length >= 6);
    const a = rawKeys.filter((r) => r.key === tenantA);
    const b = rawKeys.filter((r) => r.key === tenantB);
    expect(a).toHaveLength(3);
    expect(b).toHaveLength(3);
    expect(new Set(a.map((r) => r.partition)).size).toBe(1);
    expect(new Set(b.map((r) => r.partition)).size).toBe(1);
  }, 30_000);

  it('delivers each message to every consumer group, in the tenant context', async () => {
    await until(() => received.one.length >= 6 && received.two.length >= 6);
    expect(received.one).toHaveLength(6);
    expect(received.two).toHaveLength(6);
    expect(received.one.filter((m) => m.tenantId === tenantA).map((m) => m.payload.i)).toEqual([0, 1, 2]);   // per-tenant order kept
  }, 30_000);

  it('ignores a redelivered event (same event id) thanks to the processedEvents check', async () => {
    const before = received.one.length;
    const msg: BusMessage = { eventId: crypto.randomUUID(), type: 'kt.dup', tenantId: tenantA, requestId: 't', occurredAt: new Date().toISOString(), version: 1, payload: {} };
    await kt.publish(TOPICS.domain, msg);
    await kt.publish(TOPICS.domain, msg);
    await until(() => rawKeys.filter((r) => r.eventId === msg.eventId).length >= 2);
    await until(() => received.one.length > before);
    await new Promise((r) => setTimeout(r, 1500));   // give the duplicate time to (not) arrive
    expect(rawKeys.filter((r) => r.eventId === msg.eventId)).toHaveLength(2);   // Kafka did deliver it twice
    expect(received.one.filter((m) => m.eventId === msg.eventId)).toHaveLength(1);   // handled once
  }, 30_000);

  it('retries a poison message, then moves it to awaaz.dlq keyed by the same tenant', async () => {
    await runWithTenant(tenantB, 't', () => publish(TOPICS.interpreted, 'kt.poison', { bad: true }));
    await until(() => dlqSeen.some((d) => d.dead.message.type === 'kt.poison' && d.key === tenantB));
    const d = dlqSeen.find((x) => x.dead.message.type === 'kt.poison' && x.key === tenantB)!;
    expect(failingCalls).toBe(config.BUS_MAX_ATTEMPTS);
    expect(d.key).toBe(tenantB);
    expect(d.dead).toMatchObject({ originalTopic: TOPICS.interpreted, group: `test-fail-${run}`, error: 'poison message' });
  }, 40_000);

  it('fails fast with KAFKA_UNAVAILABLE when the broker cannot be reached', async () => {
    const dead = new KafkaTransport(['localhost:1'], `awaaz-test-down-${run}`);
    await expect(dead.start()).rejects.toBeTruthy();
    const t0 = Date.now();
    await expect(dead.publish(TOPICS.domain, { eventId: 'x', type: 'kt.x', tenantId: tenantA, requestId: 't', occurredAt: '', version: 1, payload: {} }))
      .rejects.toMatchObject({ code: 'KAFKA_UNAVAILABLE' });
    expect(Date.now() - t0).toBeLessThan(100);
    await dead.stop();
  }, 30_000);
});
