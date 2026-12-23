// Domain events (invoice.created, payment.recorded, ...). Services call publishDomainEvent() after
// their database work has succeeded. The event goes to the `domain.events` topic, keyed by tenant.
//
// Publishing is best-effort (assignment Task 4.3): if Kafka is down the business operation has
// already been committed and still succeeds; the event is logged as not published. The consumers
// (notifications, audit, cache invalidation, live updates) then miss it; the cache also expires
// on its own TTL. A transactional outbox would close that gap (see report, future work).
import { TOPICS, publish, type BusMessage } from './bus';
import { logger } from './logger';

export type DomainEvent<T = Record<string, unknown>> = BusMessage<T>;

/** Last events published in this process (tests and debugging only). */
export const recentEvents: DomainEvent[] = [];

export async function publishDomainEvent(type: string, payload: Record<string, unknown>): Promise<DomainEvent | null> {
  try {
    const event = await publish(TOPICS.domain, type, payload);
    recentEvents.push(event);
    if (recentEvents.length > 200) recentEvents.shift();
    return event;
  } catch (err) {
    logger.warn({ err: (err as Error).message, type }, 'domain event not published (broker unavailable)');
    return null;
  }
}
