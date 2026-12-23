// Redis cache for the two dashboard tiles: today's sales and pending dues.
//
//   key                                   value                 invalidated by
//   awaaz:t:<tenantId>:sales:<YYYY-MM-DD>  dailySales() JSON     invoice.created, invoice.discounted, payment.recorded
//   awaaz:t:<tenantId>:dues               pendingDues(5) JSON   the same events
//
// The tenant id is part of every key and comes from the request context (the verified JWT), so one
// business can never read another's cached numbers. Invalidation is event-driven (consumer group
// `awaaz-cache` on domain.events); a TTL is only a safety net for a missed event.
// Redis is optional: when it is down or errors, the value is computed from MongoDB ("BYPASS").
import type Redis from 'ioredis';
import { config } from '../../config';
import { getRedis, redisReady } from '../../platform/redis';
import { getContext } from '../../platform/context';
import { logger } from '../../platform/logger';
import { pktDate } from '../../platform/time';
import type { BusMessage } from '../../platform/bus';

export type CacheStatus = 'HIT' | 'MISS' | 'BYPASS';
export interface Cached<T> { value: T; cache: CacheStatus; ms: number }

export const INVALIDATING_EVENTS = ['invoice.created', 'invoice.discounted', 'payment.recorded'];

export const salesKey = (tenantId: string, date = pktDate()) => `awaaz:t:${tenantId}:sales:${date}`;
export const duesKey = (tenantId: string) => `awaaz:t:${tenantId}:dues`;

let clientFn: () => Redis | null = () => (redisReady() ? getRedis() : null);
/** Tests: replace the Redis client (e.g. with null to simulate an outage). */
export const setCacheClient = (fn: () => Redis | null) => { clientFn = fn; };
export const resetCacheClient = () => { clientFn = () => (redisReady() ? getRedis() : null); };

function tenantOrThrow() {
  const tid = getContext()?.tenantId;
  if (!tid) throw new Error('cache needs a tenant context');
  return tid;
}

export async function cached<T>(key: string, compute: () => Promise<T>): Promise<Cached<T>> {
  const t0 = performance.now();
  const ms = () => Math.round((performance.now() - t0) * 100) / 100;
  const redis = clientFn();
  if (redis) {
    try {
      const hit = await redis.get(key);
      if (hit !== null) return { value: JSON.parse(hit) as T, cache: 'HIT', ms: ms() };
      const value = await compute();
      await redis.set(key, JSON.stringify(value), 'EX', config.CACHE_TTL_SEC);
      return { value, cache: 'MISS', ms: ms() };
    } catch (err) {
      logger.debug({ err: (err as Error).message }, 'cache bypassed');
    }
  }
  return { value: await compute(), cache: 'BYPASS', ms: ms() };
}

export const cacheKeysForTenant = () => {
  const tid = tenantOrThrow();
  return { sales: salesKey(tid), dues: duesKey(tid) };
};

/** Consumer (group awaaz-cache) on domain.events. */
export async function invalidateDashboard(msg: BusMessage) {
  if (!INVALIDATING_EVENTS.includes(msg.type)) return;
  const redis = clientFn();
  if (!redis) return;   // nothing cached while Redis is down
  // Only today's sales are cached, so today's key and the dues key are all there is to drop.
  await redis.del(salesKey(msg.tenantId), duesKey(msg.tenantId));
}
