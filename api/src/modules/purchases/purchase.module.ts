// Purchases from suppliers. Buying stock increases it; an item not yet in the catalogue is created.
import { Router } from 'express';
import { Schema, model, isValidObjectId, type Types } from 'mongoose';
import { z } from 'zod';
import { tenantPlugin } from '../tenancy/tenantPlugin';
import { Supplier } from '../suppliers/supplier.module';
import { Product } from '../products/product.model';
import { changeStock } from '../products/product.service';
import { Errors } from '../../platform/errors';
import { normalizeName } from '../../platform/text';
import { publishDomainEvent } from '../../platform/events';
import { inTransaction } from '../../platform/tx';
import { parse } from '../../platform/validate';
import * as S from '../../platform/schemas';

const purchaseSchema = new Schema(
  {
    supplierId: { type: Schema.Types.ObjectId, ref: 'Supplier', required: true },
    supplierName: { type: String, required: true },
    items: [{ _id: false, productId: Schema.Types.ObjectId, name: String, qty: Number, unitCost: Number, lineTotal: Number }],
    total: { type: Number, required: true, min: 0 },
    date: { type: Date, required: true, default: () => new Date() },
    voiceCommandId: { type: Schema.Types.ObjectId },
  },
  { timestamps: true },
);
purchaseSchema.plugin(tenantPlugin);
purchaseSchema.index({ tenantId: 1, date: -1 });
export const Purchase = model('Purchase', purchaseSchema);

export async function recordPurchase(input: { supplierId: string; items: { productId?: string; name?: string; qty: number; unitCost: number }[]; voiceCommandId?: string }) {
  const supplier = isValidObjectId(input.supplierId) ? await Supplier.findById(input.supplierId).lean() : null;
  if (!supplier) throw Errors.notFound('Supplier');

  const purchase = await inTransaction(async (session) => {
    const lines = [] as { productId: Types.ObjectId; name: string; qty: number; unitCost: number; lineTotal: number }[];
    for (const it of input.items) {
      let product = it.productId ? await Product.findById(it.productId).session(session) : await Product.findOne({ nameNormalized: normalizeName(it.name!) }).session(session);
      if (!product && it.productId) throw Errors.notFound('Product');
      if (!product) [product] = await Product.create([{ name: it.name }], { session });
      lines.push({ productId: product._id, name: product.name, qty: it.qty, unitCost: it.unitCost, lineTotal: Math.round(it.qty * it.unitCost) });
    }
    const [p] = await Purchase.create([{
      supplierId: supplier._id, supplierName: supplier.name, items: lines, total: lines.reduce((a, l) => a + l.lineTotal, 0), voiceCommandId: input.voiceCommandId,
    }], { session });
    for (const l of lines) await changeStock(l.productId, l.qty, 'purchase', { reason: `from ${supplier.name}`, refType: 'purchase', refId: p._id, session });
    return p.toObject();
  });
  await publishDomainEvent('purchase.recorded', { purchaseId: String(purchase._id), supplierId: String(supplier._id), total: purchase.total });
  return purchase;
}

export const purchaseCreateSchema = z.object({
  supplierId: S.objectId,
  items: z.array(z.object({ productId: S.objectId.optional(), name: S.name.optional(), qty: S.qty, unitCost: S.moneyOrZero })
    .refine((l) => l.productId || l.name, 'Each item needs a product or a name')).min(1).max(50),
});
export const purchaseRouter = Router();
purchaseRouter.post('/', async (req, res) => { res.status(201).json(await recordPurchase(parse(purchaseCreateSchema, req.body))); });
purchaseRouter.get('/', async (req, res) => {
  const { limit } = parse(z.object({ limit: S.limit }), req.query);
  res.json({ items: await Purchase.find().sort({ date: -1 }).limit(limit).lean() });
});
