// Payments. "Ahmed paid Rs 2,000 today" does not name a bill, so the amount is allocated to the
// customer's unpaid invoices oldest-first (FIFO). Each touched invoice gets new paid/balance/status
// in the same transaction as the payment record.
import { Router } from 'express';
import { Schema, model, isValidObjectId } from 'mongoose';
import { z } from 'zod';
import { tenantPlugin } from '../tenancy/tenantPlugin';
import { Invoice, statusFor } from '../invoices/invoice.model';
import { Customer } from '../customers/customer.model';
import { Business } from '../businesses/business.model';
import { getContext } from '../../platform/context';
import { AppError, Errors } from '../../platform/errors';
import { publishDomainEvent } from '../../platform/events';
import { inTransaction } from '../../platform/tx';
import { parse } from '../../platform/validate';
import * as S from '../../platform/schemas';

export const PAYMENT_METHODS = ['cash', 'bank', 'easypaisa', 'jazzcash', 'other'] as const;

const paymentSchema = new Schema(
  {
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true },
    customerName: { type: String, required: true },
    customerPhone: { type: String },
    businessName: { type: String },
    amount: { type: Number, required: true, min: 1 },
    method: { type: String, enum: PAYMENT_METHODS, default: 'cash' },
    direction: { type: String, enum: ['received', 'sent'], default: 'received' },
    receiptNumber: { type: String },
    allocations: [{ _id: false, invoiceId: Schema.Types.ObjectId, invoiceNumber: String, amount: Number }],
    receivedAt: { type: Date, required: true, default: () => new Date() },
    note: { type: String, maxlength: 200 },
    voiceCommandId: { type: Schema.Types.ObjectId },
  },
  { timestamps: true },
);
paymentSchema.plugin(tenantPlugin);
paymentSchema.index({ tenantId: 1, receivedAt: -1 });
paymentSchema.index({ tenantId: 1, customerId: 1, receivedAt: -1 });
paymentSchema.index({ tenantId: 1, receiptNumber: 1 }, { unique: true, partialFilterExpression: { receiptNumber: { $type: 'string' } } });
paymentSchema.index({ customerPhone: 1, receivedAt: -1 });
export const Payment = model('Payment', paymentSchema);

export async function recordPayment(input: { customerId: string; amount: number; invoiceId?: string; method?: (typeof PAYMENT_METHODS)[number]; note?: string; voiceCommandId?: string }) {
  const customer = isValidObjectId(input.customerId) ? await Customer.findById(input.customerId).lean() : null;
  if (!customer) throw Errors.notFound('Customer');

  const payment = await inTransaction(async (session) => {
    const invoices = input.invoiceId
      ? await Invoice.find({ _id: input.invoiceId, customerId: customer._id, balance: { $gt: 0 } }).session(session)
      : await Invoice.find({ customerId: customer._id, balance: { $gt: 0 } }).sort({ date: 1 }).session(session);
    const outstanding = invoices.reduce((a, i) => a + i.balance, 0);
    if (outstanding === 0) throw new AppError(409, 'NO_DUES', `${customer.name} has nothing to pay`);
    if (input.amount > outstanding) throw new AppError(409, 'OVERPAYMENT', `${customer.name} owes only Rs ${outstanding}`, { outstanding });

    let left = input.amount;
    const allocations = [];
    for (const inv of invoices) {
      if (left === 0) break;
      const take = Math.min(left, inv.balance);
      inv.paid += take;
      inv.balance -= take;
      inv.status = statusFor(inv.total, inv.paid);
      await inv.save({ session });
      allocations.push({ invoiceId: inv._id, invoiceNumber: inv.invoiceNumber, amount: take });
      left -= take;
    }
    const [p] = await Payment.create([{
      customerId: customer._id, customerName: customer.name, customerPhone: customer.phone, businessName: invoices[0].businessName,
      amount: input.amount, method: input.method ?? 'cash', allocations, note: input.note, voiceCommandId: input.voiceCommandId,
    }], { session });
    return p.toObject();
  });

  await publishDomainEvent('payment.recorded', {
    paymentId: String(payment._id), customerId: String(customer._id), customerPhone: customer.phone ?? null, amount: payment.amount,
    invoices: payment.allocations.map((a) => a.invoiceNumber),
  });
  return payment;
}

export async function sendPayment(input: {
  customerId: string;
  amount: number;
  method?: (typeof PAYMENT_METHODS)[number];
  note?: string;
  phone?: string;
  voiceCommandId?: string;
}) {
  const customer = isValidObjectId(input.customerId) ? await Customer.findById(input.customerId) : null;
  if (!customer) throw Errors.notFound('Customer');

  // If the owner spoke a phone number and the customer didn't have one yet, attach it so the
  // customer can log in later with that phone number and see this exact receipt.
  if (input.phone && !customer.phone) {
    customer.phone = input.phone;
    await customer.save();
  }

  const payment = await inTransaction(async (session) => {
    const biz = await Business.findOneAndUpdate(
      { _id: getContext()!.tenantId },
      { $inc: { receiptSeq: 1 } },
      { new: true, session },
    );
    const receiptNumber = `RCP-${String(biz?.receiptSeq ?? 1).padStart(6, '0')}`;
    const [p] = await Payment.create([{
      customerId: customer._id,
      customerName: customer.name,
      customerPhone: customer.phone ?? input.phone ?? undefined,
      businessName: biz?.name,
      amount: input.amount,
      method: input.method ?? 'cash',
      direction: 'sent',
      receiptNumber,
      allocations: [],
      note: input.note,
      voiceCommandId: input.voiceCommandId,
    }], { session });
    return p.toObject();
  });

  await publishDomainEvent('payment.sent', {
    paymentId: String(payment._id),
    receiptNumber: payment.receiptNumber,
    customerId: String(customer._id),
    customerPhone: payment.customerPhone ?? null,
    amount: payment.amount,
    method: payment.method,
    note: payment.note ?? null,
  });
  return payment;
}

export async function listPayments(q: { customerId?: string; limit?: number }) {
  return Payment.find(q.customerId ? { customerId: q.customerId } : {}).sort({ receivedAt: -1 }).limit(q.limit ?? 50).lean();
}

export const paymentCreateSchema = z.object({
  customerId: S.objectId, amount: S.money, invoiceId: S.objectId.optional(), method: z.enum(PAYMENT_METHODS).optional(), note: z.string().max(200).optional(),
});
export const paymentSendSchema = z.object({
  customerId: S.objectId, amount: S.money, method: z.enum(PAYMENT_METHODS).optional(), note: z.string().max(200).optional(), phone: S.phone.optional(),
});
export const paymentRouter = Router();
paymentRouter.post('/', async (req, res) => { res.status(201).json(await recordPayment(parse(paymentCreateSchema, req.body))); });
paymentRouter.post('/send', async (req, res) => { res.status(201).json(await sendPayment(parse(paymentSendSchema, req.body))); });
paymentRouter.get('/', async (req, res) => {
  res.json({ items: await listPayments(parse(z.object({ customerId: S.objectId.optional(), limit: S.limit }), req.query)) });
});
