import { Router } from 'express';
import { Schema, model } from 'mongoose';
import { z } from 'zod';
import { tenantPlugin } from '../tenancy/tenantPlugin';
import { publishDomainEvent } from '../../platform/events';
import { parse } from '../../platform/validate';
import { dayRange } from '../../platform/time';
import * as S from '../../platform/schemas';

export const EXPENSE_CATEGORIES = ['rent', 'electricity', 'gas', 'water', 'salary', 'transport', 'repair', 'food', 'phone', 'other'] as const;

const expenseSchema = new Schema(
  {
    category: { type: String, enum: EXPENSE_CATEGORIES, required: true },
    amount: { type: Number, required: true, min: 1 },
    note: { type: String, maxlength: 200 },
    date: { type: Date, required: true, default: () => new Date() },
    voiceCommandId: { type: Schema.Types.ObjectId },
  },
  { timestamps: true },
);
expenseSchema.plugin(tenantPlugin);
expenseSchema.index({ tenantId: 1, date: -1 });
export const Expense = model('Expense', expenseSchema);

export async function recordExpense(input: { category: (typeof EXPENSE_CATEGORIES)[number]; amount: number; note?: string; voiceCommandId?: string }) {
  const e = (await Expense.create(input)).toObject();
  await publishDomainEvent('expense.recorded', { expenseId: String(e._id), category: e.category, amount: e.amount });
  return e;
}

export const expenseCreateSchema = z.object({ category: z.enum(EXPENSE_CATEGORIES), amount: S.money, note: z.string().max(200).optional() });
export const expenseRouter = Router();
expenseRouter.post('/', async (req, res) => { res.status(201).json(await recordExpense(parse(expenseCreateSchema, req.body))); });
expenseRouter.get('/', async (req, res) => {
  const q = parse(z.object({ from: S.isoDate.optional(), to: S.isoDate.optional(), limit: S.limit }), req.query);
  const date = q.from || q.to ? { ...(q.from && { $gte: dayRange(q.from).start }), ...(q.to && { $lt: dayRange(q.to).end }) } : undefined;
  res.json({ items: await Expense.find(date ? { date } : {}).sort({ date: -1 }).limit(q.limit).lean() });
});
