// Customer notifications (simulated delivery: stored in MongoDB and pushed over Socket.IO; no SMS
// or WhatsApp is sent). Created by the `awaaz-notifier` consumer group from domain events.
//
// A notification stores structured data, not text: the customer portal renders it in the
// customer's own language. The (tenantId, eventId) unique index makes the consumer idempotent even
// without the bus's processedEvents check.
import { Schema, model } from 'mongoose';
import { tenantPlugin } from '../tenancy/tenantPlugin';
import { Business } from '../businesses/business.model';
import type { BusMessage } from '../../platform/bus';
import { emitToCustomer } from '../../platform/realtime';

export const NOTIFY_TYPES = ['invoice.created', 'invoice.discounted', 'payment.recorded', 'payment.sent', 'reminder.sent'] as const;
export type NotifyType = (typeof NOTIFY_TYPES)[number];

const notificationSchema = new Schema(
  {
    eventId: { type: String, required: true },
    type: { type: String, enum: NOTIFY_TYPES, required: true },
    customerPhone: { type: String, required: true },
    businessName: { type: String },
    amount: { type: Number },
    invoiceNumber: { type: String },
    invoiceNumbers: [{ type: String }],
    readAt: { type: Date },
  },
  { timestamps: true },
);
notificationSchema.plugin(tenantPlugin);
notificationSchema.index({ tenantId: 1, eventId: 1 }, { unique: true });
notificationSchema.index({ customerPhone: 1, createdAt: -1 });   // portal: newest first, across businesses
export const Notification = model('Notification', notificationSchema);

export function notificationView(n: any) {
  return {
    id: String(n._id), type: n.type, businessName: n.businessName ?? null, amount: n.amount ?? null,
    invoiceNumber: n.invoiceNumber ?? null, invoiceNumbers: n.invoiceNumbers ?? [], read: Boolean(n.readAt), createdAt: n.createdAt,
  };
}

/** Consumer (group awaaz-notifier) on domain.events. Runs in the event's tenant context. */
export async function notifyCustomer(msg: BusMessage<any>) {
  if (!(NOTIFY_TYPES as readonly string[]).includes(msg.type)) return;
  const p = msg.payload;
  if (!p.customerPhone) return;   // customer has no phone => no portal account to notify
  const business = await Business.findById(msg.tenantId, { name: 1 }).lean();
  const amount = msg.type === 'invoice.created' ? p.total : p.amount ?? p.amountDue;
  const doc = await Notification.findOneAndUpdate(
    { eventId: msg.eventId },
    {
      $setOnInsert: {
        eventId: msg.eventId, type: msg.type, customerPhone: p.customerPhone, businessName: business?.name ?? null,
        amount, invoiceNumber: p.invoiceNumber ?? p.receiptNumber, invoiceNumbers: p.invoices,
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).lean();
  emitToCustomer(p.customerPhone, 'notification', notificationView(doc));
}
