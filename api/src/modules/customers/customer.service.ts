// Business logic lives in services so that both REST routes and the voice-action executor call
// exactly the same code. None of these functions takes a tenantId: the tenant plugin applies it.
import { isValidObjectId } from 'mongoose';
import { Customer } from './customer.model';
import { AppError, Errors } from '../../platform/errors';
import { escapeRegex, normalizeName } from '../../platform/text';
import { normalizePhone } from '../auth/phone';

export async function createCustomer(input: { name: string; phone: string; notes?: string }) {
  const normalized = normalizePhone(input.phone ?? '');
  if (!normalized) throw new AppError(400, 'PHONE_REQUIRED', 'A valid mobile number is required to add a customer');
  if (await Customer.exists({ phone: normalized })) throw Errors.conflict('A customer with this phone already exists');
  return (await Customer.create({ ...input, phone: normalized })).toObject();
}

export async function searchCustomers(q?: string, limit = 50) {
  const filter = q ? { nameNormalized: { $regex: escapeRegex(normalizeName(q)) } } : {};
  return Customer.find(filter).sort({ name: 1 }).limit(limit).lean();
}

export async function getCustomer(id: string) {
  if (!isValidObjectId(id)) return null;
  return Customer.findById(id).lean();
}

export async function updateCustomer(id: string, patch: { name?: string; phone?: string; notes?: string }) {
  if (!isValidObjectId(id)) throw Errors.notFound('Customer');
  const c = await Customer.findById(id);
  if (!c) throw Errors.notFound('Customer');
  Object.assign(c, patch);
  await c.save();
  return c.toObject();
}

/** Used by the voice resolver: exact normalised match first, then prefix match. */
export async function findByName(name: string) {
  const n = normalizeName(name);
  const exact = await Customer.find({ nameNormalized: n }).limit(5).lean();
  if (exact.length) return exact;
  return Customer.find({ nameNormalized: { $regex: `^${escapeRegex(n)}` } }).limit(5).lean();
}
