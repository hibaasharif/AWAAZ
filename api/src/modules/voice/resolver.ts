// Stage after validation: turn names into database records and decide what to ask the owner.
//
//   missing / invalid value   -> clarification question ("What is the price of the dupatta?")
//   ambiguous or unknown name -> choice ("Which Ahmed?" ... or "Add new customer")
//   rule would fail           -> rejected with a clear reason (paying more than owed, not enough stock)
//   otherwise                 -> resolved actions for the confirmation card (or an answer, for questions)
//
// Everything here only reads. Nothing is written before the owner confirms.
import { Types } from 'mongoose';
import { CATALOGUE, type ActionKind, type ActionType, type ValidatedAction } from './catalogue';
import { Customer } from '../customers/customer.model';
import { findByName } from '../customers/customer.service';
import { Product } from '../products/product.model';
import { findProductByName } from '../products/product.service';
import { Supplier, findSupplierByName } from '../suppliers/supplier.module';
import { Invoice } from '../invoices/invoice.model';
import { normalizeName } from '../../platform/text';

export interface Message { code: string; text: string; vars?: Record<string, unknown> }
export interface Ref { id?: string; name: string; isNew?: boolean }
export interface ResolvedItem { productId?: string; name: string; qty: number; unitPrice?: number | null; unitCost?: number; lineTotal?: number; isNew?: boolean; unit?: string }
export interface ResolvedAction {
  type: ActionType; kind: ActionKind; params: Record<string, any>;
  customer?: Ref & { due?: number; phone?: string | null };
  supplier?: Ref;
  product?: Ref & { stockQty?: number; unit?: string; price?: number | null };
  items?: ResolvedItem[];
  total?: number;
  invoice?: { id: string; number: string; balance: number };
}
export interface ChoiceOption { id: string; label: string; detail?: string }
export type Resolution =
  | { state: 'ready'; actions: ResolvedAction[]; notes: Message[] }
  | { state: 'clarify'; clarification: { actionIndex: number; missing: string[]; invalid: string[]; question: Message } }
  | { state: 'choose'; choice: { actionIndex: number; path: string; entity: 'customer' | 'product' | 'supplier'; query: string; options: ChoiceOption[]; allowNew: boolean; requiresPhone?: boolean; suggestedPhone?: string | null; question: Message } }
  | { state: 'reject'; message: Message };

export type Overrides = Record<string, string>; // `${actionIndex}:${path}` -> record id | 'new'
export type NewCustomerData = Record<string, { name?: string; phone: string }>; // `${actionIndex}:${path}` -> new customer details

const NEW = 'new';
class Stop { constructor(public result: Exclude<Resolution, { state: 'ready' }>) {} }

// ------------------------------------------------------------------ questions
const FIELD_LABEL: Record<string, string> = {
  customerName: 'customer name', name: 'name', supplierName: 'supplier name', productName: 'product', amount: 'amount',
  unitPrice: 'price', unitCost: 'cost', qty: 'quantity', category: 'expense type', items: 'items', phone: 'phone number',
  newName: 'new name', price: 'price', date: 'date', period: 'period', method: 'payment method', invoiceNumber: 'bill number',
};
function fieldOf(path: string) { return path.replace(/^.*\./, '').replace(/\[\d+\]$/, ''); }
function itemNameAt(a: ValidatedAction, path: string) {
  const m = /^items\[(\d+)\]\./.exec(path);
  return m ? a.params.items?.[Number(m[1])]?.productName ?? 'the item' : a.params.productName ?? 'it';
}
function question(a: ValidatedAction, path: string, invalid: boolean): Message {
  const field = fieldOf(path);
  if (invalid) return { code: 'REPEAT_FIELD', text: `Please say the ${FIELD_LABEL[field] ?? field} again.`, vars: { field } };
  const product = itemNameAt(a, path);
  switch (field) {
    case 'customerName': return { code: 'ASK_CUSTOMER', text: 'Which customer?' };
    case 'supplierName': return { code: 'ASK_SUPPLIER', text: 'Which supplier?' };
    case 'productName': return { code: 'ASK_PRODUCT', text: 'Which product?' };
    case 'name': return { code: 'ASK_NAME', text: 'What is the name?' };
    case 'amount': return { code: 'ASK_AMOUNT', text: 'How much, in rupees?' };
    case 'unitPrice': case 'price': return { code: 'ASK_PRICE', text: `What is the price of ${product}?`, vars: { product } };
    case 'unitCost': return { code: 'ASK_COST', text: `What did ${product} cost per unit?`, vars: { product } };
    case 'qty': return { code: 'ASK_QTY', text: `How many ${product}?`, vars: { product } };
    case 'category': return { code: 'ASK_EXPENSE_CATEGORY', text: 'What was the expense for?' };
    case 'items': return { code: 'ASK_ITEMS', text: 'What was bought?' };
    case 'phone': return { code: 'ASK_PHONE', text: 'What is the phone number?' };
    case 'newName': return { code: 'ASK_WHAT_TO_CHANGE', text: 'What should be changed?' };
    default: return { code: 'ASK_DETAIL', text: `Please tell me the ${FIELD_LABEL[field] ?? field}.`, vars: { field } };
  }
}

// ------------------------------------------------------------------ lookups
async function dueOf(customerId: string) {
  const [r] = await Invoice.aggregate([
    { $match: { customerId: new Types.ObjectId(customerId), balance: { $gt: 0 } } },
    { $group: { _id: null, due: { $sum: '$balance' } } },
  ]);
  return r?.due ?? 0;
}
const customerOption = async (c: { _id: unknown; name: string; phone?: string | null }) => {
  const due = await dueOf(String(c._id));
  return { id: String(c._id), label: c.name, detail: [c.phone ? `…${c.phone.slice(-4)}` : null, due ? `owes Rs ${due}` : null].filter(Boolean).join(' · ') || undefined };
};

// ------------------------------------------------------------------ main
export async function resolve(validated: ValidatedAction[], overrides: Overrides = {}, newCustomerData: NewCustomerData = {}): Promise<Resolution> {
  const real = validated.filter((a) => a.kind !== 'none');
  const none = validated.filter((a) => a.kind === 'none');
  const notes: Message[] = [];
  if (!real.length) {
    const unsupported = none.find((a) => a.type === 'unsupported');
    return { state: 'reject', message: unsupported
      ? { code: 'UNSUPPORTED', text: 'Sorry, I cannot do that yet.', vars: { request: unsupported.params.request ?? null } }
      : { code: 'UNRELATED', text: 'That is not about your business. Please say a business command.' } };
  }
  if (none.length) notes.push({ code: 'PART_IGNORED', text: 'Part of what you said is not something I can do; I ignored that part.' });

  // 1. Missing or invalid values: ask, never guess.
  for (const [i, a] of real.entries()) {
    const first = a.invalid[0] ?? a.missing[0];
    if (first) return { state: 'clarify', clarification: { actionIndex: i, missing: a.missing, invalid: a.invalid, question: question(a, first, !!a.invalid.length) } };
  }

  // 2. Names -> records.
  const newCustomers = new Map<string, { name: string; phone: string }>();   // normalised name -> new customer details (with required phone)
  const newSuppliers = new Map<string, number>();
  const saleTotals = new Map<string, number>();     // customer key -> total of bills created in this command
  const out: ResolvedAction[] = [];
  try {
    for (const [i, a] of real.entries()) {
      const r: ResolvedAction = { type: a.type, kind: a.kind, params: a.params };
      const ov = (path: string) => overrides[`${i}:${path}`];
      const cust = async (path: string, name: string, mode: 'sale' | 'existing' | 'query', knownPhone?: string) => {
        const key = normalizeName(name);
        const o = ov(path);
        if (o === NEW && mode === 'sale') {
          const nc = newCustomerData[`${i}:${path}`];
          const phone = nc?.phone ?? knownPhone;
          const finalName = nc?.name?.trim() || name;
          if (!phone) {
            throw new Stop({ state: 'choose', choice: {
              actionIndex: i, path, entity: 'customer', query: finalName, options: [], allowNew: true, requiresPhone: true, suggestedPhone: knownPhone ?? null,
              question: { code: 'NEW_CUSTOMER_PHONE', text: `${finalName} is not a customer yet. Enter a mobile number to add them.`, vars: { name: finalName } },
            } });
          }
          if (await Customer.exists({ phone })) {
            throw new Stop({ state: 'reject', message: { code: 'DUPLICATE_PHONE', text: 'A customer with this phone number already exists.' } });
          }
          newCustomers.set(key, { name: finalName, phone });
          newCustomers.set(normalizeName(finalName), { name: finalName, phone });
          return { name: finalName, isNew: true, phone };
        }
        if (o && o !== NEW) {
          const c = await Customer.findById(o).lean();
          if (c) return { id: String(c._id), name: c.name, phone: c.phone ?? null };
        }
        if (newCustomers.has(key)) {
          const nc = newCustomers.get(key)!;
          return { name: nc.name, isNew: true, phone: nc.phone };
        }
        const matches = await findByName(name);
        if (matches.length === 1) return { id: String(matches[0]._id), name: matches[0].name, phone: matches[0].phone ?? null };
        if (!matches.length && mode === 'query') return { name };
        if (!matches.length && mode === 'existing') throw new Stop({ state: 'reject', message: { code: 'NO_SUCH_CUSTOMER', text: `There is no customer named ${name}.`, vars: { name } } });
        throw new Stop({ state: 'choose', choice: {
          actionIndex: i, path, entity: 'customer', query: name, options: await Promise.all(matches.map(customerOption)), allowNew: mode === 'sale',
          ...(mode === 'sale' && { requiresPhone: true, suggestedPhone: knownPhone ?? null }),
          question: matches.length
            ? { code: 'CHOOSE_CUSTOMER', text: `Which ${name}?`, vars: { name } }
            : { code: 'NEW_CUSTOMER_PHONE', text: `${name} is not a customer yet. Enter a mobile number to add them.`, vars: { name } },
        } });
      };
      const prod = async (path: string, name: string, mode: 'sale' | 'create' | 'existing') => {
        const o = ov(path);
        if (o === NEW) return { name, isNew: true };
        if (o) { const p = await Product.findById(o).lean(); if (p) return p; }
        const matches = await findProductByName(name);
        if (matches.length === 1) return matches[0];
        if (!matches.length) {
          if (mode === 'existing') throw new Stop({ state: 'reject', message: { code: 'NO_SUCH_PRODUCT', text: `There is no product named ${name}.`, vars: { name } } });
          return { name, isNew: true };
        }
        throw new Stop({ state: 'choose', choice: {
          actionIndex: i, path, entity: 'product', query: name, allowNew: mode !== 'existing',
          options: matches.map((p) => ({ id: String(p._id), label: p.name, detail: `${p.stockQty} ${p.unit}${p.price != null ? ` · Rs ${p.price}` : ''}` })),
          question: { code: 'CHOOSE_PRODUCT', text: `Which ${name}?`, vars: { name } },
        } });
      };
      const supp = async (path: string, name: string) => {
        const key = normalizeName(name);
        const o = ov(path);
        if (o === NEW || newSuppliers.has(key)) { newSuppliers.set(key, i); return { name, isNew: true }; }
        if (o) { const s = await Supplier.findById(o).lean(); if (s) return { id: String(s._id), name: s.name }; }
        const matches = await findSupplierByName(name);
        if (matches.length === 1) return { id: String(matches[0]._id), name: matches[0].name };
        throw new Stop({ state: 'choose', choice: {
          actionIndex: i, path, entity: 'supplier', query: name, allowNew: true,
          options: matches.map((s) => ({ id: String(s._id), label: s.name, detail: s.phone ? `…${s.phone.slice(-4)}` : undefined })),
          question: matches.length ? { code: 'CHOOSE_SUPPLIER', text: `Which ${name}?`, vars: { name } } : { code: 'NEW_SUPPLIER', text: `${name} is not a supplier yet. Add as a new supplier?`, vars: { name } },
        } });
      };
      const p = a.params;
      const dueFor = async (c: Ref) => (c.id ? await dueOf(c.id) : 0) + (saleTotals.get(c.id ?? normalizeName(c.name)) ?? 0);

      switch (a.type) {
        case 'customer.create': {
          if (p.phone && (await Customer.exists({ phone: p.phone }))) throw new Stop({ state: 'reject', message: { code: 'DUPLICATE_PHONE', text: 'A customer with this phone number already exists.' } });
          if ((await findByName(p.name)).some((c) => normalizeName(c.name) === normalizeName(p.name))) notes.push({ code: 'SAME_NAME_EXISTS', text: `You already have a customer named ${p.name}.`, vars: { name: p.name } });
          newCustomers.set(normalizeName(p.name), { name: p.name, phone: p.phone });
          r.customer = { name: p.name, isNew: true, phone: p.phone };
          break;
        }
        case 'customer.update':
          if (!p.newName && !p.phone) return { state: 'clarify', clarification: { actionIndex: i, missing: ['newName'], invalid: [], question: question(a, 'newName', false) } };
          r.customer = await cust('customerName', p.customerName, 'existing');
          break;
        case 'supplier.create':
          newSuppliers.set(normalizeName(p.name), i);
          r.supplier = { name: p.name, isNew: true };
          break;
        case 'product.create':
          if ((await findProductByName(p.name)).some((x) => x.nameNormalized === normalizeName(p.name))) throw new Stop({ state: 'reject', message: { code: 'PRODUCT_EXISTS', text: `${p.name} is already in your products.`, vars: { name: p.name } } });
          r.product = { name: p.name, isNew: true, unit: p.unit ?? 'piece', price: p.price ?? null, stockQty: p.stockQty ?? 0 };
          break;
        case 'product.update': {
          if (p.price == null && !p.newName && !p.unit) return { state: 'clarify', clarification: { actionIndex: i, missing: ['price'], invalid: [], question: question(a, 'price', false) } };
          const x = await prod('productName', p.productName, 'existing') as any;
          r.product = { id: String(x._id), name: x.name, stockQty: x.stockQty, unit: x.unit, price: x.price ?? null };
          break;
        }
        case 'stock.add': case 'stock.reduce': case 'stock.adjust': {
          const x = await prod('productName', p.productName, a.type === 'stock.add' ? 'create' : 'existing') as any;
          r.product = x.isNew ? { name: x.name, isNew: true, stockQty: 0, unit: 'piece', price: null } : { id: String(x._id), name: x.name, stockQty: x.stockQty, unit: x.unit, price: x.price ?? null };
          if (a.type === 'stock.reduce' && p.qty > (r.product.stockQty ?? 0)) {
            throw new Stop({ state: 'reject', message: { code: 'INSUFFICIENT_STOCK', text: `Only ${r.product.stockQty} ${r.product.unit} of ${r.product.name} in stock.`, vars: { product: r.product.name, available: r.product.stockQty } } });
          }
          break;
        }
        case 'invoice.create': {
          r.customer = await cust('customerName', p.customerName, 'sale');
          r.items = [];
          for (const [k, it] of (p.items as any[]).entries()) {
            const x = await prod(`items[${k}].productName`, it.productName, 'sale') as any;
            const unitPrice = it.unitPrice ?? (x.isNew ? null : x.price ?? null);
            if (unitPrice == null) {
              return { state: 'clarify', clarification: { actionIndex: i, missing: [`items[${k}].unitPrice`], invalid: [], question: question(a, `items[${k}].unitPrice`, false) } };
            }
            if (!x.isNew && it.qty > x.stockQty) {
              throw new Stop({ state: 'reject', message: { code: 'INSUFFICIENT_STOCK', text: `Only ${x.stockQty} ${x.unit} of ${x.name} in stock.`, vars: { product: x.name, available: x.stockQty } } });
            }
            r.items.push(x.isNew ? { name: it.productName, qty: it.qty, unitPrice, lineTotal: Math.round(it.qty * unitPrice), isNew: true }
              : { productId: String(x._id), name: x.name, qty: it.qty, unitPrice, lineTotal: Math.round(it.qty * unitPrice), unit: x.unit });
          }
          r.total = r.items.reduce((s, it) => s + (it.lineTotal ?? 0), 0);
          const key = r.customer.id ?? normalizeName(r.customer.name);
          saleTotals.set(key, (saleTotals.get(key) ?? 0) + r.total);
          break;
        }
        case 'invoice.discount': {
          r.customer = await cust('customerName', p.customerName, 'existing');
          const inv = await Invoice.findOne({ customerId: r.customer.id, balance: { $gt: 0 }, ...(p.invoiceNumber && { invoiceNumber: String(p.invoiceNumber).toUpperCase() }) }).sort({ date: -1 }).lean();
          if (!inv) throw new Stop({ state: 'reject', message: { code: 'NO_UNPAID_BILL', text: `${r.customer.name} has no unpaid bill.`, vars: { name: r.customer.name } } });
          if (p.amount > inv.balance) throw new Stop({ state: 'reject', message: { code: 'DISCOUNT_TOO_LARGE', text: `The bill has only Rs ${inv.balance} left.`, vars: { balance: inv.balance } } });
          r.invoice = { id: String(inv._id), number: inv.invoiceNumber, balance: inv.balance };
          break;
        }
        case 'payment.send': {
          r.customer = await cust('customerName', p.customerName, 'sale', p.phone ?? undefined);
          if (p.phone && !r.customer.phone) r.customer.phone = p.phone;
          break;
        }
        case 'payment.record': case 'reminder.send': {
          r.customer = await cust('customerName', p.customerName, 'existing');
          r.customer.due = await dueFor(r.customer);
          if (!r.customer.due) throw new Stop({ state: 'reject', message: { code: 'NO_DUES', text: `${r.customer.name} has nothing to pay.`, vars: { name: r.customer.name } } });
          if (a.type === 'payment.record' && p.amount > r.customer.due) {
            throw new Stop({ state: 'reject', message: { code: 'OVERPAYMENT', text: `${r.customer.name} owes only Rs ${r.customer.due}.`, vars: { name: r.customer.name, due: r.customer.due } } });
          }
          break;
        }
        case 'purchase.record': {
          r.supplier = await supp('supplierName', p.supplierName);
          r.items = [];
          for (const it of p.items as any[]) {
            const exact = (await findProductByName(it.productName)).find((x) => x.nameNormalized === normalizeName(it.productName));
            r.items.push({ productId: exact ? String(exact._id) : undefined, name: exact?.name ?? it.productName, qty: it.qty, unitCost: it.unitCost, lineTotal: Math.round(it.qty * it.unitCost), isNew: !exact });
          }
          r.total = r.items.reduce((s, it) => s + (it.lineTotal ?? 0), 0);
          break;
        }
        case 'invoice.search': case 'invoice.get':
          if (p.customerName) r.customer = await cust('customerName', p.customerName, 'query');
          break;
        default:
          break; // expense.record and the remaining queries need no lookups
      }
      out.push(r);
    }
  } catch (e) {
    if (e instanceof Stop) return e.result;
    throw e;
  }
  return { state: 'ready', actions: out, notes };
}

export const describe = (type: ActionType) => CATALOGUE[type].description;
