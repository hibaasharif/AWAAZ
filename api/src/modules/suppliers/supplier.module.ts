// Suppliers: model, service and routes in one small file (the module is simple).
import { Router } from 'express';
import { Schema, model, isValidObjectId } from 'mongoose';
import { z } from 'zod';
import { tenantPlugin } from '../tenancy/tenantPlugin';
import { normalizeName, escapeRegex } from '../../platform/text';
import { parse } from '../../platform/validate';
import { Errors } from '../../platform/errors';
import * as S from '../../platform/schemas';

const supplierSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    nameNormalized: { type: String, required: true },
    phone: { type: String },
    notes: { type: String, maxlength: 300 },
  },
  { timestamps: true },
);
supplierSchema.plugin(tenantPlugin);
supplierSchema.index({ tenantId: 1, phone: 1 }, { unique: true, partialFilterExpression: { phone: { $type: 'string' } } });
supplierSchema.index({ tenantId: 1, nameNormalized: 1 });
supplierSchema.pre('validate', function () { if (this.name) this.nameNormalized = normalizeName(this.name); });
export const Supplier = model('Supplier', supplierSchema);

// ---- service
export async function createSupplier(input: { name: string; phone?: string; notes?: string }) {
  if (input.phone && (await Supplier.exists({ phone: input.phone }))) throw Errors.conflict('A supplier with this phone already exists');
  return (await Supplier.create(input)).toObject();
}
export async function searchSuppliers(q?: string, limit = 50) {
  const filter = q ? { nameNormalized: { $regex: escapeRegex(normalizeName(q)) } } : {};
  return Supplier.find(filter).sort({ name: 1 }).limit(limit).lean();
}
export async function findSupplierByName(name: string) {
  const n = normalizeName(name);
  const exact = await Supplier.find({ nameNormalized: n }).limit(5).lean();
  return exact.length ? exact : Supplier.find({ nameNormalized: { $regex: `^${escapeRegex(n)}` } }).limit(5).lean();
}

// ---- routes
export const supplierCreateSchema = z.object({ name: S.name, phone: S.phone.optional(), notes: z.string().max(300).optional() });
export const supplierRouter = Router();
supplierRouter.get('/', async (req, res) => {
  const { q, limit } = parse(z.object({ q: z.string().max(80).optional(), limit: S.limit }), req.query);
  res.json({ items: await searchSuppliers(q, limit) });
});
supplierRouter.post('/', async (req, res) => { res.status(201).json(await createSupplier(parse(supplierCreateSchema, req.body))); });
supplierRouter.get('/:id', async (req, res) => {
  const s = isValidObjectId(req.params.id) ? await Supplier.findById(req.params.id).lean() : null;
  if (!s) throw Errors.notFound('Supplier');
  res.json(s);
});
