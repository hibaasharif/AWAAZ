import { Router } from 'express';
import { z } from 'zod';
import { parse } from '../../platform/validate';
import { Errors } from '../../platform/errors';
import { normalizePhone } from '../auth/phone';
import * as svc from './customer.service';

export const customerRouter = Router();

const phone = z.string().max(20).transform((v, ctx) => normalizePhone(v) ?? (ctx.addIssue({ code: 'custom', message: 'Invalid phone' }), z.NEVER));
export const customerCreateSchema = z.object({ name: z.string().trim().min(1).max(80), phone, notes: z.string().max(300).optional() });
export const customerUpdateSchema = customerCreateSchema.partial().refine((v) => Object.keys(v).length > 0, 'Nothing to update');

customerRouter.get('/', async (req, res) => {
  const { q, limit } = parse(z.object({ q: z.string().max(80).optional(), limit: z.coerce.number().int().min(1).max(100).default(50) }), req.query);
  res.json({ items: await svc.searchCustomers(q, limit) });
});

customerRouter.post('/', async (req, res) => {
  res.status(201).json(await svc.createCustomer(parse(customerCreateSchema, req.body)));
});

customerRouter.get('/:id', async (req, res) => {
  const c = await svc.getCustomer(req.params.id);
  if (!c) throw Errors.notFound('Customer');
  res.json(c);
});

customerRouter.patch('/:id', async (req, res) => {
  res.json(await svc.updateCustomer(req.params.id, parse(customerUpdateSchema, req.body)));
});
