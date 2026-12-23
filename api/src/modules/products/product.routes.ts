import { Router } from 'express';
import { z } from 'zod';
import { parse } from '../../platform/validate';
import { Errors } from '../../platform/errors';
import * as S from '../../platform/schemas';
import { UNITS } from './product.model';
import * as svc from './product.service';

export const productCreateSchema = z.object({
  name: S.name, unit: z.enum(UNITS).optional(), price: S.moneyOrZero.optional(),
  stockQty: z.number().min(0).max(1_000_000).optional(), lowStockThreshold: z.number().min(0).max(100_000).optional(),
});
export const productUpdateSchema = productCreateSchema.omit({ stockQty: true }).partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export const stockSchema = z.object({
  productId: S.objectId, action: z.enum(['add', 'reduce', 'adjust']),
  qty: z.number().min(0).max(1_000_000), reason: z.string().max(200).optional(), unitPrice: S.moneyOrZero.optional(),
}).refine((v) => v.action === 'adjust' || v.qty > 0, { message: 'Quantity must be more than zero', path: ['qty'] });

export const productRouter = Router();
productRouter.get('/', async (req, res) => {
  const { q, limit } = parse(z.object({ q: z.string().max(80).optional(), limit: S.limit }), req.query);
  res.json({ items: await svc.searchProducts(q, limit) });
});
productRouter.post('/', async (req, res) => { res.status(201).json(await svc.createProduct(parse(productCreateSchema, req.body))); });
productRouter.get('/:id', async (req, res) => {
  const p = await svc.getProduct(req.params.id);
  if (!p) throw Errors.notFound('Product');
  res.json(p);
});
productRouter.patch('/:id', async (req, res) => { res.json(await svc.updateProduct(req.params.id, parse(productUpdateSchema, req.body))); });

export const inventoryRouter = Router();
inventoryRouter.post('/stock', async (req, res) => {
  const b = parse(stockSchema, req.body);
  res.json(await svc.stockAction(b.action, b.productId, b.qty, { reason: b.reason, unitPrice: b.unitPrice }));
});
inventoryRouter.get('/transactions', async (req, res) => {
  const { productId, limit } = parse(z.object({ productId: S.objectId.optional(), limit: S.limit }), req.query);
  res.json({ items: await svc.listInventoryTransactions(productId, limit) });
});
