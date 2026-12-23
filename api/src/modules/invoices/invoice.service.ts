import mongoose, { isValidObjectId, Types } from 'mongoose';
import { Invoice, statusFor, type InvoiceStatus } from './invoice.model';
import { Customer } from '../customers/customer.model';
import { Product } from '../products/product.model';
import { Business } from '../businesses/business.model';
import { changeStock } from '../products/product.service';
import { getContext } from '../../platform/context';
import { AppError, Errors } from '../../platform/errors';
import { publishDomainEvent } from '../../platform/events';
import { inTransaction } from '../../platform/tx';

export interface InvoiceLineInput { productId?: string; name?: string; qty: number; unitPrice?: number }
export interface InvoiceInput { customerId: string; items: InvoiceLineInput[]; discount?: number; date?: Date; notes?: string; voiceCommandId?: string }

const tenantOid = () => new Types.ObjectId(getContext()!.tenantId);

export async function createInvoice(input: InvoiceInput) {
  const customer = isValidObjectId(input.customerId) ? await Customer.findById(input.customerId).lean() : null;
  if (!customer) throw Errors.notFound('Customer');

  // Resolve every line before touching the database.
  const lines = [] as { productId?: Types.ObjectId; name: string; qty: number; unitPrice: number; lineTotal: number }[];
  for (const l of input.items) {
    if (l.productId) {
      const p = isValidObjectId(l.productId) ? await Product.findById(l.productId).lean() : null;
      if (!p) throw Errors.notFound('Product');
      const unitPrice = l.unitPrice ?? p.price;
      if (unitPrice === undefined || unitPrice === null) throw new AppError(422, 'PRICE_REQUIRED', `Price of ${p.name} is not known`, { product: p.name });
      lines.push({ productId: p._id, name: p.name, qty: l.qty, unitPrice, lineTotal: Math.round(l.qty * unitPrice) });
    } else {
      if (!l.name) throw Errors.badRequest('Each item needs a product or a name');
      if (l.unitPrice === undefined) throw new AppError(422, 'PRICE_REQUIRED', `Price of ${l.name} is required`, { product: l.name });
      lines.push({ name: l.name, qty: l.qty, unitPrice: l.unitPrice, lineTotal: Math.round(l.qty * l.unitPrice) });
    }
  }
  const subtotal = lines.reduce((a, l) => a + l.lineTotal, 0);
  const discount = input.discount ?? 0;
  if (discount > subtotal) throw new AppError(422, 'DISCOUNT_TOO_LARGE', 'Discount cannot be more than the bill');
  const total = subtotal - discount;

  const invoice = await inTransaction(async (session) => {
    // Atomic per-business counter => unique, gap-free numbers even under concurrency.
    const biz = await Business.findOneAndUpdate({ _id: tenantOid() }, { $inc: { invoiceSeq: 1 } }, { new: true, session });
    const invoiceNumber = `INV-${String(biz!.invoiceSeq).padStart(6, '0')}`;
    const [inv] = await Invoice.create([{
      invoiceNumber, customerId: customer._id, customerName: customer.name, customerPhone: customer.phone, businessName: biz!.name,
      items: lines, subtotal, discount, total, paid: 0, balance: total, status: statusFor(total, 0),
      date: input.date ?? new Date(), notes: input.notes, voiceCommandId: input.voiceCommandId,
    }], { session });
    for (const l of lines) {
      if (l.productId) await changeStock(l.productId, -l.qty, 'sale', { reason: invoiceNumber, refType: 'invoice', refId: inv._id, session });
    }
    return inv.toObject();
  });

  await publishDomainEvent('invoice.created', {
    invoiceId: String(invoice._id), invoiceNumber: invoice.invoiceNumber, customerId: String(customer._id),
    customerPhone: customer.phone ?? null, total: invoice.total,
  });
  return invoice;
}

export interface InvoiceQuery { status?: InvoiceStatus; customerId?: string; from?: Date; to?: Date; number?: string; limit?: number; skip?: number }

/**
 * Invoice list in ONE database round trip: the customer's current name/phone is joined with
 * $lookup instead of one extra query per invoice (no N+1). The tenant plugin prepends
 * { $match: { tenantId } }; the $lookup also matches tenantId so the join cannot cross tenants.
 */
export async function listInvoices(q: InvoiceQuery = {}) {
  const match: Record<string, unknown> = {};
  if (q.status) match.status = q.status;
  if (q.customerId) match.customerId = new Types.ObjectId(q.customerId);
  if (q.number) match.invoiceNumber = q.number.toUpperCase();
  if (q.from || q.to) match.date = { ...(q.from && { $gte: q.from }), ...(q.to && { $lt: q.to }) };
  const tid = tenantOid();
  return Invoice.aggregate([
    { $match: match },
    { $sort: { date: -1 } },
    { $skip: q.skip ?? 0 },
    { $limit: q.limit ?? 50 },
    { $lookup: {
      from: 'customers',
      let: { cid: '$customerId' },
      pipeline: [{ $match: { $expr: { $and: [{ $eq: ['$_id', '$$cid'] }, { $eq: ['$tenantId', tid] }] } } }, { $project: { name: 1, phone: 1 } }],
      as: 'customer',
    } },
    { $set: { customer: { $first: '$customer' } } },
    { $project: { items: 0 } },
  ]);
}

export async function getInvoice(idOrNumber: string) {
  const filter = isValidObjectId(idOrNumber) ? { _id: idOrNumber } : { invoiceNumber: idOrNumber.toUpperCase() };
  return Invoice.findOne(filter).lean();
}

/** "Give Ahmed Rs 500 off his last bill": invoiceId, or the customer's most recent invoice with a balance. */
export async function applyDiscount(input: { amount: number; invoiceId?: string; customerId?: string }) {
  let inv;
  if (input.invoiceId) inv = isValidObjectId(input.invoiceId) ? await Invoice.findById(input.invoiceId) : null;
  else if (input.customerId) inv = await Invoice.findOne({ customerId: input.customerId, balance: { $gt: 0 } }).sort({ date: -1 });
  else throw Errors.badRequest('Say which bill or which customer');
  if (!inv) throw Errors.notFound('Unpaid invoice');
  if (input.amount > inv.balance) throw new AppError(422, 'DISCOUNT_TOO_LARGE', `Discount is more than the remaining Rs ${inv.balance}`, { balance: inv.balance });
  inv.discount += input.amount;
  inv.total -= input.amount;
  inv.balance = inv.total - inv.paid;
  inv.status = statusFor(inv.total, inv.paid);
  await inv.save();
  await publishDomainEvent('invoice.discounted', { invoiceId: String(inv._id), invoiceNumber: inv.invoiceNumber, amount: input.amount, customerPhone: inv.customerPhone ?? null });
  return inv.toObject();
}

