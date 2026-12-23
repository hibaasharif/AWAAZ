// Reusable zod field schemas. Money is whole rupees (integers) — small shops price in rupees,
// and integers avoid floating-point rounding in totals.
import { z } from 'zod';
import { isValidObjectId } from 'mongoose';
import { normalizePhone } from '../modules/auth/phone';

export const objectId = z.string().refine((v) => isValidObjectId(v), 'Invalid id');
export const money = z.number().int('Amount must be whole rupees').positive().max(100_000_000);
export const moneyOrZero = z.number().int().min(0).max(100_000_000);
export const qty = z.number().positive().max(1_000_000);
export const name = z.string().trim().min(1).max(80);
export const phone = z.string().max(20).transform((v, ctx) => {
  const p = normalizePhone(v);
  if (!p) { ctx.addIssue({ code: 'custom', message: 'Invalid phone' }); return z.NEVER; }
  return p;
});
export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
export const limit = z.coerce.number().int().min(1).max(100).default(50);
