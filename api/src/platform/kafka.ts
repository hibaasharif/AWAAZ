// Kafka transport for the message bus (kafkajs, pure JavaScript).
//
//  * Topics are created at start-up (KAFKA_PARTITIONS partitions, replication 1 on the single dev broker).
//  * Every message is keyed by tenantId, so one business's events stay in order on one partition while
//    different businesses spread over the partitions.
//  * One kafkajs consumer per consumer group; a group can subscribe to several topics.
//  * The producer is idempotent (no duplicates from producer retries).
//  * If the broker is down the API still starts: publish() fails fast with KAFKA_UNAVAILABLE (voice
//    commands then return a clear 503, ordinary REST operations carry on) and the transport keeps
//    reconnecting in the background.
import { Kafka, logLevel, type Consumer, type Producer } from 'kafkajs';
import { config } from '../config';
import { logger } from './logger';
import { AppError } from './errors';
import { TOPICS, type BusMessage, type Handler, type Topic, type Transport } from './bus';

type State = 'stopped' | 'connecting' | 'up' | 'down';

export class KafkaTransport implements Transport {
  private kafka: Kafka;
  private producer: Producer;
  private consumers: Consumer[] = [];
  private groups = new Map<string, Map<Topic, Handler[]>>();
  private state: State = 'stopped';
  private retryTimer: NodeJS.Timeout | null = null;
  private joined: Promise<void>[] = [];

  constructor(brokers = config.kafkaBrokers, private clientId = config.KAFKA_CLIENT_ID) {
    this.kafka = new Kafka({
      clientId, brokers, logLevel: logLevel.NOTHING,
      connectionTimeout: 3000, requestTimeout: 10000,
      retry: { retries: 2, initialRetryTime: 300 },
    });
    this.producer = this.kafka.producer({ idempotent: true, maxInFlightRequests: 1, allowAutoTopicCreation: false });
    this.producer.on(this.producer.events.DISCONNECT, () => { if (this.state === 'up') this.markDown('producer disconnected'); });
  }

  status() { return this.state; }

  subscribe(topic: Topic, group: string, handler: Handler) {
    if (this.state !== 'stopped') throw new Error('Register Kafka consumers before start()');
    const topics = this.groups.get(group) ?? new Map<Topic, Handler[]>();
    topics.set(topic, [...(topics.get(topic) ?? []), handler]);
    this.groups.set(group, topics);
  }

  async publish(topic: Topic, msg: BusMessage) {
    if (this.state !== 'up') throw new AppError(503, 'KAFKA_UNAVAILABLE', 'The message broker is not available');
    await this.producer.send({
      topic,
      messages: [{ key: msg.tenantId, value: JSON.stringify(msg), headers: { eventId: msg.eventId, type: msg.type } }],
    });
  }

  /** Connect in the background; resolves once connected (tests await it, the server does not). */
  async start(): Promise<void> {
    if (this.state === 'up' || this.state === 'connecting') return;
    this.state = 'connecting';
    try {
      const admin = this.kafka.admin();
      await admin.connect();
      const existing = new Set(await admin.listTopics());
      const wanted = Object.values(TOPICS).filter((t) => !existing.has(t));
      if (wanted.length) {
        await admin.createTopics({ waitForLeaders: true, topics: wanted.map((topic) => ({ topic, numPartitions: config.KAFKA_PARTITIONS, replicationFactor: 1 })) });
      }
      await admin.disconnect();
      await this.producer.connect();
      for (const [groupId, topics] of this.groups) await this.startConsumer(groupId, topics);
      this.state = 'up';
      logger.info({ groups: [...this.groups.keys()], created: wanted }, 'kafka connected');
    } catch (err) {
      this.markDown((err as Error).message);
      throw err;
    }
  }

  private async startConsumer(groupId: string, topics: Map<Topic, Handler[]>) {
    const consumer = this.kafka.consumer({ groupId, sessionTimeout: 15000, heartbeatInterval: 3000, retry: { retries: 5 } });
    this.joined.push(new Promise((resolve) => { consumer.on(consumer.events.GROUP_JOIN, () => resolve()); }));
    await consumer.connect();
    // fromBeginning only applies to partitions this group has never committed. Starting from 'latest'
    // there silently skipped events produced while a restarted consumer was still joining; since every
    // handler is idempotent (processedEvents), replaying from the start is safe and loses nothing.
    for (const topic of topics.keys()) await consumer.subscribe({ topic, fromBeginning: true });
    await consumer.run({
      // One message at a time per partition, offset committed after the handler returns. A handler
      // only throws if even the dead-letter publish failed; the message is then redelivered.
      eachMessage: async ({ topic, message }) => {
        let msg: BusMessage;
        try { msg = JSON.parse(String(message.value)); } catch {
          logger.error({ topic, groupId }, 'unparseable kafka message skipped');
          return;
        }
        for (const handler of topics.get(topic as Topic) ?? []) await handler(msg);
      },
    });
    consumer.on(consumer.events.CRASH, (e) => {
      logger.error({ groupId, err: e.payload.error?.message, restart: e.payload.restart }, 'kafka consumer crashed');
      if (!e.payload.restart && this.state === 'up') {
        this.markDown(`consumer ${groupId} crashed: ${e.payload.error?.message ?? 'unknown'}`);
      }
    });
    this.consumers.push(consumer);
  }

  /** Resolves when every consumer has joined its group (partitions assigned). Used by tests. */
  async ready() { await Promise.all(this.joined); }

  private markDown(reason: string) {
    this.state = 'down';
    logger.warn({ reason }, 'kafka unavailable; voice commands disabled, retrying in 10 s');
    if (!this.retryTimer) {
      this.retryTimer = setTimeout(() => {
        this.retryTimer = null;
        void this.stopClients().then(() => { this.state = 'stopped'; return this.start(); }).catch(() => undefined);
      }, 10_000);
      this.retryTimer.unref();
    }
  }

  private async stopClients() {
    await Promise.allSettled([this.producer.disconnect(), ...this.consumers.map((c) => c.disconnect())]);
    this.consumers = [];
    this.joined = [];
  }

  async stop() {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    await this.stopClients();
    this.state = 'stopped';
  }
}
