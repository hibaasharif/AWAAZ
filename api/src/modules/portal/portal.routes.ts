// Customer portal (role "customer"). A customer can belong to several businesses, so these queries
// run in the tenant plugin's customer scope: the plugin forces { customerPhone: <verified phone> }
// from the JWT. Nothing the client sends can widen that filter.
import { Router } from 'express';
import { z } from 'zod';
import { isValidObjectId } from 'mongoose';
import { parse } from '../../platform/validate';
import { Errors } from '../../platform/errors';
import { Invoice } from '../invoices/invoice.model';
import { Payment } from '../payments/payment.module';
import { Reminder } from '../reminders/reminder.module';
import { Notification, notificationView } from '../notifications/notification.module';

const customer = { scope: 'customer' as const };
const listQuery = z.object({ limit: z.coerce.number().int().min(1).max(100).default(50) });

export const portalRouter = Router();

portalRouter.get('/invoices', async (req, res) => {
  const { limit } = parse(listQuery, req.query);
  const rows = await Invoice.find({}, {
    invoiceNumber: 1, businessName: 1, items: 1, subtotal: 1, discount: 1, total: 1, paid: 1, balance: 1, status: 1, date: 1,
  }).setOptions(customer).sort({ date: -1 }).limit(limit).lean();
  res.json({ invoices: rows });
});

portalRouter.get('/invoices/:id', async (req, res) => {
  if (!isValidObjectId(req.params.id)) throw Errors.notFound('Invoice');
  const inv = await Invoice.findOne({ _id: req.params.id }).setOptions(customer).lean();
  if (!inv) throw Errors.notFound('Invoice');   // another customer's invoice looks exactly like a missing one
  const { tenantId: _t, customerId: _c, voiceCommandId: _v, ...view } = inv as Record<string, unknown>;
  res.json(view);
});

portalRouter.get('/payments', async (req, res) => {
  const { limit } = parse(listQuery, req.query);
  const rows = await Payment.find({}, { businessName: 1, amount: 1, method: 1, direction: 1, receiptNumber: 1, note: 1, allocations: 1, receivedAt: 1 })
    .setOptions(customer).sort({ receivedAt: -1 }).limit(limit).lean();
  res.json({ payments: rows });
});

portalRouter.get('/reminders', async (req, res) => {
  const { limit } = parse(listQuery, req.query);
  const rows = await Reminder.find({}, { businessName: 1, invoiceNumber: 1, amountDue: 1, message: 1, createdAt: 1 })
    .setOptions(customer).sort({ createdAt: -1 }).limit(limit).lean();
  res.json({ reminders: rows });
});

portalRouter.get('/notifications', async (req, res) => {
  const { limit } = parse(listQuery, req.query);
  const [rows, unread] = await Promise.all([
    Notification.find({}).setOptions(customer).sort({ createdAt: -1 }).limit(limit).lean(),
    Notification.countDocuments({ readAt: { $exists: false } }).setOptions(customer),
  ]);
  res.json({ unread, notifications: rows.map(notificationView) });
});

portalRouter.post('/notifications/read', async (req, res) => {
  const { ids } = parse(z.object({ ids: z.array(z.string().refine(isValidObjectId, 'invalid id')).max(100).optional() }).strict(), req.body);
  const filter = { readAt: { $exists: false }, ...(ids && { _id: { $in: ids } }) };
  const r = await Notification.updateMany(filter, { $set: { readAt: new Date() } }).setOptions(customer);
  res.json({ updated: r.modifiedCount });
});
