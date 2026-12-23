// Redis is an optimisation, never a dependency: every caller must cope with `null`/errors
// (fallback to MongoDB for the cache, to in-memory counters for rate limits).
import Redis from 'ioredis';
import { config } from '../config';
import { logger } from './logger';

let client: Redis | null = null;

export function getRedis(): Redis {
  if (!client) {
    client = new Redis(config.REDIS_URL, {
      lazyConnect: false,
      enableOfflineQueue: false,     // fail immediately when down instead of queueing
      maxRetriesPerRequest: 1,
      retryStrategy: (n) => Math.min(n * 500, 5000),
    });
    client.on('error', (err) => logger.debug({ err: err.message }, 'redis error'));
  }
  return client;
}

export const redisReady = () => client?.status === 'ready';

export async function closeRedis() {
  if (client) { client.disconnect(); client = null; }
}

// Fixed-window counter. Redis when available, otherwise a per-process Map (documented degradation).
const memory = new Map<string, { n: number; resetAt: number }>();
export async function hitCounter(key: string, windowSec: number): Promise<number> {
  try {
    if (!redisReady()) throw new Error('redis not ready');
    const r = getRedis();
    const n = await r.incr(key);
    if (n === 1) await r.expire(key, windowSec);
    return n;
  } catch {
    const now = Date.now();
    const e = memory.get(key);
    if (!e || e.resetAt < now) { memory.set(key, { n: 1, resetAt: now + windowSec * 1000 }); return 1; }
    e.n += 1;
    return e.n;
  }
}
export function resetMemoryCounters() { memory.clear(); }
