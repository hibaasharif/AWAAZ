import http from 'node:http';
import { config } from './config';
import { createApp } from './app';
import { connectDb, disconnectDb, syncAllIndexes } from './platform/db';
import { getRedis, closeRedis } from './platform/redis';
import { logger } from './platform/logger';
import { setTransport } from './platform/bus';
import { KafkaTransport } from './platform/kafka';
import { setKafkaStatus } from './platform/health';
import { initRealtime, closeRealtime } from './platform/realtime';
import { registerConsumers } from './modules/events/consumers';
import { sweepAudio } from './modules/voice/pipeline';

async function main() {
  await connectDb();
  await syncAllIndexes();
  getRedis(); // connect in the background; the API works without it

  // Message bus: Kafka unless BUS=memory. Consumers must be registered before the transport starts.
  const kafka = config.BUS === 'kafka' ? new KafkaTransport() : null;
  if (kafka) { setTransport(kafka); setKafkaStatus(() => kafka.status()); }
  registerConsumers();
  // Not awaited: if Kafka is down the API still starts (voice returns 503, REST keeps working)
  // and the transport retries in the background.
  if (kafka) kafka.start().catch((err) => logger.warn({ err: err.message }, 'kafka not reachable at start-up'));

  const sweep = () => sweepAudio().then((n) => n && logger.info({ removed: n }, 'old audio removed')).catch(() => undefined);
  void sweep();
  setInterval(sweep, 5 * 60 * 1000).unref();

  const server = http.createServer(createApp());
  initRealtime(server);
  server.listen(config.PORT, () => logger.info({ port: config.PORT, env: config.NODE_ENV, bus: config.BUS }, 'api listening'));

  const shutdown = async (sig: string) => {
    logger.info({ sig }, 'shutting down');
    await closeRealtime();
    server.close();
    await kafka?.stop();
    await closeRedis();
    await disconnectDb();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => { logger.fatal({ err }, 'startup failed'); process.exit(1); });
