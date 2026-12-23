// Message bus: topics, envelope, publish and consume.
//
// Topics and consumer groups are Kafka's. The transport is pluggable: KafkaTransport (kafka.ts) in
// development and production, MemoryTransport in tests or when BUS=memory. Messages carry the tenant
// id, which is the Kafka message key, and every handler runs inside that tenant's context; the id
// never comes from a client.
//
// consume() wraps every handler with the same reliability rules, whatever the transport:
//   * idempotency: an event a group has already finished (processedEvents) is skipped;
//   * retry: a failing handler is retried BUS_MAX_ATTEMPTS times with exponential backoff;
//   * dead-letter: after the last attempt the message goes to awaaz.dlq with the error, and is
//     marked processed so it does not block the partition.
import crypto from 'node:crypto';
import { getContext, runWithContext } from './context';
import { logger } from './logger';
import { config } from '../config';
import { ProcessedEvent } from './processedEvent.model';

export const TOPICS = {
  voiceReceived: 'voice.command.received',
  interpreted: 'command.interpreted',
  confirmed: 'command.confirmed',
  domain: 'domain.events',
  dlq: 'awaaz.dlq',
} as const;
export type Topic = (typeof TOPICS)[keyof typeof TOPICS];

export interface BusMessage<T = Record<string, unknown>> {
  eventId: string;
  type: string;
  tenantId: string;   // also the Kafka message key => all events of one business stay in order
  userId?: string;
  requestId: string;
  occurredAt: string;
  version: 1;
  payload: T;
}
export type Handler = (msg: BusMessage<any>) => Promise<void>;

export interface Transport {
  publish(topic: Topic, msg: BusMessage): Promise<void>;
  subscribe(topic: Topic, group: string, handler: Handler): void;
}

/** In-process transport: delivers each message once to every consumer group, asynchronously. */
class MemoryTransport implements Transport {
  private subs = new Map<Topic, { group: string; handler: Handler }[]>();
  private inflight = new Set<Promise<void>>();
  async publish(topic: Topic, msg: BusMessage) {
    for (const { group, handler } of this.subs.get(topic) ?? []) {
      const p: Promise<void> = new Promise<void>((r) => setImmediate(r))
        .then(() => handler(msg))
        .catch((err) => logger.error({ err: (err as Error).message, topic, group, type: msg.type }, 'consumer failed'))
        .finally(() => this.inflight.delete(p));
      this.inflight.add(p);
    }
  }
  subscribe(topic: Topic, group: string, handler: Handler) {
    const list = this.subs.get(topic) ?? [];
    list.push({ group, handler });
    this.subs.set(topic, list);
  }
  /** Tests: wait until every published message (and the messages they publish) is handled. */
  async drain() {
    while (this.inflight.size) await Promise.all([...this.inflight]);
  }
}

export const memoryTransport = new MemoryTransport();
let transport: Transport = memoryTransport;
export const setTransport = (t: Transport) => { transport = t; };
export const getTransport = () => transport;

/** Publish from inside a tenant context (an authenticated request or a consumer). */
export async function publish<T extends Record<string, unknown>>(topic: Topic, type: string, payload: T): Promise<BusMessage<T>> {
  const ctx = getContext();
  if (!ctx?.tenantId) throw new Error('publish needs a tenant context');
  const msg: BusMessage<T> = {
    eventId: crypto.randomUUID(), type, tenantId: ctx.tenantId, userId: ctx.userId, requestId: ctx.requestId,
    occurredAt: new Date().toISOString(), version: 1, payload,
  };
  await transport.publish(topic, msg as BusMessage);
  return msg;
}

export interface DeadLetter {
  originalTopic: string;
  group: string;
  error: string;
  attempts: number;
  message: BusMessage;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const isDuplicateKey = (err: unknown) => (err as { code?: number })?.code === 11000;

/** Register a consumer. The handler runs in the tenant context taken from the message. */
export function consume(topic: Topic, group: string, handler: Handler) {
  transport.subscribe(topic, group, async (msg) => {
    const log = logger.child({ topic, group, type: msg.type, eventId: msg.eventId });
    if (await ProcessedEvent.exists({ group, eventId: msg.eventId })) {
      log.debug('duplicate event skipped');
      return;
    }
    const record = (outcome: 'done' | 'dead-lettered', attempts: number) =>
      ProcessedEvent.create({ group, eventId: msg.eventId, topic, type: msg.type, tenantId: msg.tenantId, outcome, attempts })
        .catch((err) => { if (!isDuplicateKey(err)) throw err; });   // a concurrent duplicate already recorded it

    let lastError = '';
    for (let attempt = 1; attempt <= config.BUS_MAX_ATTEMPTS; attempt++) {
      try {
        await runWithContext({ requestId: msg.requestId, tenantId: msg.tenantId, userId: msg.userId, role: 'owner' }, () => handler(msg));
        await record('done', attempt);
        return;
      } catch (err) {
        lastError = (err as Error).message;
        log.warn({ attempt, err: lastError }, 'consumer attempt failed');
        if (attempt < config.BUS_MAX_ATTEMPTS) await sleep(config.BUS_RETRY_BASE_MS * 2 ** (attempt - 1));
      }
    }
    if (topic === TOPICS.dlq) {
      // Never dead-letter a dead letter (that could loop); record it and move on.
      await record('dead-lettered', config.BUS_MAX_ATTEMPTS);
      log.error({ err: lastError }, 'dead-letter consumer failed; message dropped after retries');
      return;
    }
    const dead: DeadLetter = { originalTopic: topic, group, error: lastError, attempts: config.BUS_MAX_ATTEMPTS, message: msg };
    try {
      await transport.publish(TOPICS.dlq, { ...msg, eventId: crypto.randomUUID(), type: 'dead-letter', payload: dead as unknown as Record<string, unknown> });
      await record('dead-lettered', config.BUS_MAX_ATTEMPTS);
      log.error({ err: lastError }, 'message sent to the dead-letter topic');
    } catch (err) {
      // Could not even dead-letter it: throw so the transport does not commit the offset and redelivers.
      log.error({ err: (err as Error).message }, 'dead-letter publish failed');
      throw err;
    }
  });
}
