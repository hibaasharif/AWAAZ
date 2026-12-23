// Executes resolved actions by calling the SAME service functions as the REST API.
// Only catalogue types reach this switch; there is no generic "run whatever the AI said".
import { Invoice } from '../invoices/invoice.model';
import { createInvoice, applyDiscount, listInvoices, getInvoice } from '../invoices/invoice.service';
import { createCustomer, updateCustomer, searchCustomers } from '../customers/customer.service';
import { createProduct, updateProduct, stockAction, searchProducts } from '../products/product.service';
import { createSupplier, searchSuppliers } from '../suppliers/supplier.module';
import { recordPayment, sendPayment } from '../payments/payment.module';
import { sendReminder } from '../reminders/reminder.module';
import { recordPurchase } from '../purchases/purchase.module';
import { recordExpense } from '../expenses/expense.module';
import * as reports from '../reports/report.service';
import { AppError } from '../../platform/errors';
import { normalizeName } from '../../platform/text';
import { pktDate } from '../../platform/time';
import type { ResolvedAction } from './resolver';

export interface ActionResult { type: string; ok: boolean; ref?: Record<string, unknown>; error?: { code: string; message: string } }

const dateOf = (d?: string | null) => (!d || d === 'today' ? pktDate() : d === 'yesterday' ? pktDate(new Date(Date.now() - 86_400_000)) : d);

/** Read-only questions: answered straight away from MongoDB. */
export async function answerQueries(actions: ResolvedAction[]) {
  const answers = [];
  for (const a of actions) {
    const p = a.params;
    let data: unknown;
    switch (a.type) {
      case 'customer.search': data = await searchCustomers(p.query ?? undefined, 10); break;
      case 'supplier.search': data = await searchSuppliers(p.query ?? undefined, 10); break;
      case 'product.search': data = await searchProducts(p.query ?? undefined, 10); break;
      case 'invoice.search':
        data = p.customerName && !a.customer?.id ? [] : await listInvoices({ customerId: a.customer?.id, status: p.status ?? undefined, limit: 10 });
        break;
      case 'invoice.get':
        data = p.invoiceNumber ? await getInvoice(p.invoiceNumber)
          : a.customer?.id ? await Invoice.findOne({ customerId: a.customer.id }).sort({ date: -1 }).lean() : null;
        break;
      case 'report.daily_sales': data = await reports.dailySales(dateOf(p.date)); break;
      case 'report.pending_dues': data = await reports.pendingDues(10); break;
      case 'report.best_customer': data = await reports.bestCustomers(p.period ?? 'month', 5); break;
      case 'report.inventory': data = await reports.inventoryReport(); break;
      case 'report.daily_summary': data = await reports.dailySummary(dateOf(p.date)); break;
      default: throw new Error(`not a query: ${a.type}`);
    }
    answers.push({ type: a.type, data });
  }
  return answers;
}

/** Business changes, in the order the owner said them. Runs only after confirmation. */
export async function executeChanges(actions: ResolvedAction[], voiceCommandId: string): Promise<ActionResult[]> {
  const createdCustomers = new Map<string, string>();  // normalised name -> id (created earlier in this command)
  const createdSuppliers = new Map<string, string>();
  const results: ActionResult[] = [];
  const customerId = async (a: ResolvedAction) => {
    const c = a.customer!;
    if (c.id) return c.id;
    const key = normalizeName(c.name);
    if (!createdCustomers.has(key)) {
      if (!c.phone) throw new AppError(400, 'PHONE_REQUIRED', 'A valid mobile number is required to add a new customer');
      createdCustomers.set(key, String((await createCustomer({ name: c.name, phone: c.phone }))._id));
    }
    return createdCustomers.get(key)!;
  };

  for (const a of actions) {
    const p = a.params;
    try {
      let ref: Record<string, unknown> = {};
      switch (a.type) {
        case 'customer.create': {
          const c = await createCustomer({ name: p.name, phone: p.phone });
          createdCustomers.set(normalizeName(p.name), String(c._id));
          ref = { customerId: String(c._id), name: c.name };
          break;
        }
        case 'customer.update': {
          const c = await updateCustomer(a.customer!.id!, { ...(p.newName && { name: p.newName }), ...(p.phone && { phone: p.phone }) });
          ref = { customerId: String(c._id), name: c.name };
          break;
        }
        case 'supplier.create': {
          const s = await createSupplier({ name: p.name, phone: p.phone ?? undefined });
          createdSuppliers.set(normalizeName(p.name), String(s._id));
          ref = { supplierId: String(s._id), name: s.name };
          break;
        }
        case 'product.create': {
          const x = await createProduct({ name: p.name, unit: p.unit ?? undefined, price: p.price ?? undefined, stockQty: p.stockQty ?? undefined });
          ref = { productId: String(x._id), name: x.name };
          break;
        }
        case 'product.update': {
          const x = await updateProduct(a.product!.id!, { ...(p.price != null && { price: p.price }), ...(p.newName && { name: p.newName }), ...(p.unit && { unit: p.unit }) });
          ref = { productId: String(x._id), price: x.price };
          break;
        }
        case 'stock.add': case 'stock.reduce': case 'stock.adjust': {
          const action = a.type.split('.')[1] as 'add' | 'reduce' | 'adjust';
          const x = a.product!.isNew
            ? await createProduct({ name: a.product!.name, stockQty: p.qty, price: p.unitPrice ?? undefined })
            : await stockAction(action, a.product!.id!, p.qty, { reason: p.reason ?? undefined, unitPrice: p.unitPrice ?? undefined });
          ref = { productId: String(x._id), stockQty: x.stockQty };
          break;
        }
        case 'invoice.create': {
          const inv = await createInvoice({
            customerId: await customerId(a), voiceCommandId,
            items: a.items!.map((it) => (it.productId ? { productId: it.productId, qty: it.qty, unitPrice: it.unitPrice ?? undefined } : { name: it.name, qty: it.qty, unitPrice: it.unitPrice ?? undefined })),
          });
          ref = { invoiceId: String(inv._id), invoiceNumber: inv.invoiceNumber, total: inv.total };
          break;
        }
        case 'invoice.discount': {
          const inv = await applyDiscount({ amount: p.amount, invoiceId: a.invoice!.id });
          ref = { invoiceNumber: inv.invoiceNumber, total: inv.total, balance: inv.balance };
          break;
        }
        case 'payment.send': {
          const phone = a.customer!.phone ?? p.phone;
          const cid = a.customer!.id
            ? a.customer!.id
            : createdCustomers.get(normalizeName(a.customer!.name))
              ?? (() => {
                if (!phone) throw new AppError(400, 'PHONE_REQUIRED', 'A valid mobile number is required to add a new customer');
                return null;
              })()
              ?? String((await createCustomer({ name: a.customer!.name, phone }))._id);
          createdCustomers.set(normalizeName(a.customer!.name), cid);
          const pay = await sendPayment({
            customerId: cid,
            amount: p.amount,
            method: p.method ?? undefined,
            note: p.note ?? undefined,
            phone: phone ?? undefined,
            voiceCommandId,
          });
          ref = {
            paymentId: String(pay._id),
            receiptNumber: pay.receiptNumber,
            amount: pay.amount,
            method: pay.method,
            customerPhone: pay.customerPhone ?? null,
          };
          break;
        }
        case 'payment.record': {
          const pay = await recordPayment({ customerId: await customerId(a), amount: p.amount, method: p.method ?? undefined, voiceCommandId });
          ref = { paymentId: String(pay._id), allocations: pay.allocations };
          break;
        }
        case 'reminder.send': {
          const r = await sendReminder({ customerId: await customerId(a), voiceCommandId });
          ref = { reminderId: String(r._id), amountDue: r.amountDue };
          break;
        }
        case 'purchase.record': {
          let supplierId = a.supplier!.id;
          if (!supplierId) {
            const key = normalizeName(a.supplier!.name);
            supplierId = createdSuppliers.get(key) ?? String((await createSupplier({ name: a.supplier!.name }))._id);
            createdSuppliers.set(key, supplierId);
          }
          const pur = await recordPurchase({ supplierId, voiceCommandId, items: a.items!.map((it) => ({ ...(it.productId ? { productId: it.productId } : { name: it.name }), qty: it.qty, unitCost: it.unitCost! })) });
          ref = { purchaseId: String(pur._id), total: pur.total };
          break;
        }
        case 'expense.record': {
          const e = await recordExpense({ category: p.category, amount: p.amount, note: p.note ?? undefined, voiceCommandId });
          ref = { expenseId: String(e._id) };
          break;
        }
        default:
          throw new Error(`not a change action: ${a.type}`);
      }
      results.push({ type: a.type, ok: true, ref });
    } catch (err) {
      const e = err instanceof AppError ? { code: err.code, message: err.message } : { code: 'INTERNAL', message: 'Could not complete this action' };
      results.push({ type: a.type, ok: false, error: e });
    }
  }
  return results;
}
