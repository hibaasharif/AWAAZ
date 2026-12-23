// Payment reminders. Delivery is simulated: the reminder is stored (visible in the customer portal)
// and a reminder.sent event lets the notification consumer push it in real time (Phase 6).
// No SMS or WhatsApp message is ever sent.
import { Router } from 'express';
import { Schema, model, isValidObjectId } from 'mongoose';
import { z } from 'zod';
import { tenantPlugin } from '../tenancy/tenantPlugin';
import { Customer } from '../customers/customer.model';
import { Invoice } from '../invoices/invoice.model';
import { Business } from '../businesses/business.model';
import { getContext } from '../../platform/context';
import { AppError, Errors } from '../../platform/errors';
import { publishDomainEvent } from '../../platform/events';
import { parse } from '../../platform/validate';
import * as S from '../../platform/schemas';

const reminderSchema = new Schema(
  {
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true },
    customerName: { type: String, required: true },
    customerPhone: { type: String },
    businessName: { type: String },
    invoiceId: { type: Schema.Types.ObjectId, ref: 'Invoice' },
    invoiceNumber: { type: String },
    amountDue: { type: Number, required: true, min: 0 },
    message: { type: String, maxlength: 300 },
    channel: { type: String, default: 'in-app' },
    voiceCommandId: { type: Schema.Types.ObjectId },
  },
  { timestamps: true },
);
reminderSchema.plugin(tenantPlugin);
reminderSchema.index({ tenantId: 1, createdAt: -1 });
reminderSchema.index({ customerPhone: 1, createdAt: -1 });
export const Reminder = model('Reminder', reminderSchema);

export async function sendReminder(input: { customerId: string; invoiceId?: string; message?: string; voiceCommandId?: string }) {
  const customer = isValidObjectId(input.customerId) ? await Customer.findById(input.customerId).lean() : null;
  if (!customer) throw Errors.notFound('Customer');
  const invoices = await Invoice.find({ customerId: customer._id, balance: { $gt: 0 }, ...(input.invoiceId && { _id: input.invoiceId }) }).lean();
  const amountDue = invoices.reduce((a, i) => a + i.balance, 0);
  if (amountDue === 0) throw new AppError(409, 'NO_DUES', `${customer.name} has no pending payment`);
  const business = await Business.findById(getContext()!.tenantId).lean();
  const one = input.invoiceId ? invoices[0] : undefined;
  const r = (await Reminder.create({
    customerId: customer._id, customerName: customer.name, customerPhone: customer.phone, businessName: business?.name,
    invoiceId: one?._id, invoiceNumber: one?.invoiceNumber, amountDue,
    message: input.message ?? `Reminder from ${business?.name ?? 'your shop'}: Rs ${amountDue} is pending.`,
    voiceCommandId: input.voiceCommandId,
  })).toObject();
  await publishDomainEvent('reminder.sent', { reminderId: String(r._id), customerId: String(customer._id), customerPhone: customer.phone ?? null, amountDue });
  return r;
}

export const reminderCreateSchema = z.object({ customerId: S.objectId, invoiceId: S.objectId.optional(), message: z.string().max(300).optional() });
export const reminderRouter = Router();
reminderRouter.post('/', async (req, res) => { res.status(201).json(await sendReminder(parse(reminderCreateSchema, req.body))); });
reminderRouter.get('/', async (req, res) => {
  const { limit } = parse(z.object({ limit: S.limit }), req.query);
  res.json({ items: await Reminder.find().sort({ createdAt: -1 }).limit(limit).lean() });
});
