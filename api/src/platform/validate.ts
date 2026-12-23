import type { z } from 'zod';
import { Errors } from './errors';

/** Parses input with a zod schema; unknown keys are stripped (so e.g. a client `tenantId` is dropped). */
export function parse<T extends z.ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data ?? {});
  if (!r.success) throw Errors.badRequest('Validation failed', r.error.flatten());
  return r.data;
}
