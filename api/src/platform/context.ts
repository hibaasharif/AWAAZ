// Per-request (or per-event) context carried through async calls with AsyncLocalStorage.
// The tenant id here is set ONLY from a verified JWT (HTTP) or from the Kafka message key (workers).
import { AsyncLocalStorage } from 'node:async_hooks';

export type Role = 'owner' | 'customer';

export interface RequestContext {
  requestId: string;
  tenantId?: string;      // business id, owners only
  userId?: string;
  role?: Role;
  phone?: string;         // verified phone (used to scope the customer portal)
}

const als = new AsyncLocalStorage<RequestContext>();

export const runWithContext = <T>(ctx: RequestContext, fn: () => T): T => als.run(ctx, fn);
export const getContext = (): RequestContext | undefined => als.getStore();

/** Update the current context in place (e.g. after authentication). */
export function setContext(patch: Partial<RequestContext>): void {
  const store = als.getStore();
  if (!store) throw new Error('No request context to update');
  Object.assign(store, patch);
}

/** Used by Kafka workers and scripts: run fn with an explicit tenant (taken from the event, never from a client). */
export const runWithTenant = <T>(tenantId: string, requestId: string, fn: () => T): T =>
  als.run({ requestId, tenantId, role: 'owner' }, fn);
