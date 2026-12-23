// Invoices, discounts, payments, reminders, purchases, expenses and reports — with business rules.
import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { app, onboardedOwner } from '../helpers';
import { recentEvents } from '../../src/platform/events';

type Owner = Awaited<ReturnType<typeof onboardedOwner>>;
let O: Owner;
let ahmed: string, sana: string, noPhone: string, sugar: string;
const call = (o: Owner) => ({
  get: (u: string) => request(app).get(u).set(o.auth),
  post: (u: string, b: object) => request(app).post(u).set(o.auth).send(b),
});
const api = () => call(O);
const invoice = (customerId: string, items: object[], extra: object = {}) => api().post('/api/v1/invoices', { customerId, items, ...extra });

beforeAll(async () => {
  O = await onboardedOwner('Riaz Tailors');
  ahmed = (await api().post('/api/v1/customers', { name: 'Ahmed', phone: '03331112222' }).expect(201)).body._id;
  sana = (await api().post('/api/v1/customers', { name: 'Sana', phone: '03331113333' }).expect(201)).body._id;
  noPhone = (await api().post('/api/v1/customers', { name: 'Walk-in', phone: '03331114444' }).expect(201)).body._id;
  await api().post('/api/v1/customers', { name: 'Missing Phone' }).expect(400);
  sugar = (await api().post('/api/v1/products', { name: 'Sugar', unit: 'kg', price: 150, stockQty: 20 }).expect(201)).body._id;
});

describe('invoices', () => {
  it('creates an invoice from a free-text item ("Rs 12,000 for the sewing machine")', async () => {
    const r = await invoice(ahmed, [{ name: 'Sewing machine', qty: 1, unitPrice: 12000 }]).expect(201);
    expect(r.body).toMatchObject({
      invoiceNumber: 'INV-000001', customerName: 'Ahmed', customerPhone: '+923331112222', businessName: 'Riaz Tailors',
      subtotal: 12000, discount: 0, total: 12000, paid: 0, balance: 12000, status: 'unpaid',
    });
    expect(r.body.items[0]).toMatchObject({ name: 'Sewing machine', qty: 1, unitPrice: 12000, lineTotal: 12000 });
    expect(recentEvents.at(-1)).toMatchObject({ type: 'invoice.created', payload: { invoiceNumber: 'INV-000001' } });
  });

  it('uses the catalogue price, reduces stock, numbers sequentially', async () => {
    const r = await invoice(sana, [{ productId: sugar, qty: 4 }, { name: 'Stitching', qty: 2, unitPrice: 500 }]).expect(201);
    expect(r.body).toMatchObject({ invoiceNumber: 'INV-000002', subtotal: 1600, total: 1600 });
    const p = await api().get(`/api/v1/products/${sugar}`).expect(200);
    expect(p.body.stockQty).toBe(16);
  });

  it('refuses a sale larger than the stock, and leaves nothing behind (transaction)', async () => {
    const r = await invoice(sana, [{ productId: sugar, qty: 999 }]).expect(409);
    expect(r.body.error.code).toBe('INSUFFICIENT_STOCK');
    const list = await api().get('/api/v1/invoices').expect(200);
    expect(list.body.items).toHaveLength(2);           // no half-created invoice
    const next = await invoice(noPhone, [{ name: 'Button', qty: 10, unitPrice: 5 }]).expect(201);
    expect(next.body.invoiceNumber).toBe('INV-000003'); // counter rolled back too
  });

  it('asks for a price that is not known (no guessing)', async () => {
    const r = await invoice(ahmed, [{ name: 'Thread', qty: 2 }]).expect(422);
    expect(r.body.error.code).toBe('PRICE_REQUIRED');
  });

  it('invoice numbers are unique per business: another business starts at INV-000001', async () => {
    const B = await onboardedOwner('Other Shop');
    const c = (await call(B).post('/api/v1/customers', { name: 'Ahmed', phone: '03331115555' }).expect(201)).body._id;
    const r = await call(B).post('/api/v1/invoices', { customerId: c, items: [{ name: 'X', qty: 1, unitPrice: 10 }] }).expect(201);
    expect(r.body.invoiceNumber).toBe('INV-000001');
    await call(B).get(`/api/v1/invoices?customerId=${ahmed}`).expect(200).then((x) => expect(x.body.items).toHaveLength(0));
  });

  it('retrieves by id and by number; searches by status and customer', async () => {
    const byNo = await api().get('/api/v1/invoices/inv-000001').expect(200);
    await api().get(`/api/v1/invoices/${byNo.body._id}`).expect(200);
    const unpaid = await api().get('/api/v1/invoices?status=unpaid').expect(200);
    expect(unpaid.body.items.length).toBe(3);
    const mine = await api().get(`/api/v1/invoices?customerId=${ahmed}`).expect(200);
    expect(mine.body.items.map((i: { invoiceNumber: string }) => i.invoiceNumber)).toEqual(['INV-000001']);
    await api().get('/api/v1/invoices/INV-999999').expect(404);
  });

  it('lists invoices in ONE database command (no N+1) with the customer joined', async () => {
    const commands: string[] = [];
    mongoose.set('debug', (coll: string, method: string) => { commands.push(`${coll}.${method}`); });
    try {
      const r = await api().get('/api/v1/invoices').expect(200);
      expect(r.body.items.length).toBe(3);
      expect(r.body.items[0].customer).toBeDefined();
    } finally { mongoose.set('debug', false); }
    expect(commands.filter((c) => c.startsWith('invoices.') || c.startsWith('customers.'))).toEqual(['invoices.aggregate']);
  });

  it('applies a discount to the customer\'s last bill and refuses one larger than the balance', async () => {
    const r = await api().post('/api/v1/invoices/discount', { customerId: ahmed, amount: 500 }).expect(200);
    expect(r.body).toMatchObject({ invoiceNumber: 'INV-000001', discount: 500, total: 11500, balance: 11500, status: 'unpaid' });
    await api().post('/api/v1/invoices/discount', { customerId: ahmed, amount: 50000 }).expect(422);
  });
});

describe('payments', () => {
  it('records a partial payment: status becomes partly_paid', async () => {
    const r = await api().post('/api/v1/payments', { customerId: ahmed, amount: 2000 }).expect(201);
    expect(r.body.allocations).toEqual([{ invoiceId: expect.any(String), invoiceNumber: 'INV-000001', amount: 2000 }]);
    const inv = await api().get('/api/v1/invoices/INV-000001').expect(200);
    expect(inv.body).toMatchObject({ paid: 2000, balance: 9500, status: 'partly_paid' });
    expect(recentEvents.at(-1)!.type).toBe('payment.recorded');
  });

  it('allocates oldest-first across several bills and marks them paid', async () => {
    await invoice(ahmed, [{ name: 'Repair', qty: 1, unitPrice: 1000 }]).expect(201); // INV-000004
    const r = await api().post('/api/v1/payments', { customerId: ahmed, amount: 10000, method: 'easypaisa' }).expect(201);
    expect(r.body.allocations.map((a: { invoiceNumber: string; amount: number }) => [a.invoiceNumber, a.amount])).toEqual([['INV-000001', 9500], ['INV-000004', 500]]);
    expect((await api().get('/api/v1/invoices/INV-000001')).body.status).toBe('paid');
    expect((await api().get('/api/v1/invoices/INV-000004')).body).toMatchObject({ status: 'partly_paid', balance: 500 });
  });

  it('refuses paying more than is owed, and paying when nothing is owed', async () => {
    const over = await api().post('/api/v1/payments', { customerId: ahmed, amount: 501 }).expect(409);
    expect(over.body.error).toMatchObject({ code: 'OVERPAYMENT', details: { outstanding: 500 } });
    await api().post('/api/v1/payments', { customerId: ahmed, amount: 500, invoiceId: (await api().get('/api/v1/invoices/INV-000004')).body._id }).expect(201);
    const none = await api().post('/api/v1/payments', { customerId: ahmed, amount: 1 }).expect(409);
    expect(none.body.error.code).toBe('NO_DUES');
  });

  it('rejects non-integer and negative amounts', async () => {
    await api().post('/api/v1/payments', { customerId: sana, amount: 10.5 }).expect(400);
    await api().post('/api/v1/payments', { customerId: sana, amount: -5 }).expect(400);
  });

  it('lists payments', async () => {
    const r = await api().get(`/api/v1/payments?customerId=${ahmed}`).expect(200);
    expect(r.body.items).toHaveLength(3);
  });
});

describe('reminders', () => {
  it('sends an in-app reminder for pending dues', async () => {
    const r = await api().post('/api/v1/reminders', { customerId: sana }).expect(201);
    expect(r.body).toMatchObject({ customerName: 'Sana', amountDue: 1600, channel: 'in-app', businessName: 'Riaz Tailors' });
    expect(r.body.message).toContain('1600');
    expect(recentEvents.at(-1)!.type).toBe('reminder.sent');
  });
  it('refuses a reminder when nothing is due', async () => {
    const r = await api().post('/api/v1/reminders', { customerId: ahmed }).expect(409);
    expect(r.body.error.code).toBe('NO_DUES');
  });
});

describe('purchases and expenses', () => {
  it('a purchase adds stock and creates unknown products', async () => {
    const sup = (await api().post('/api/v1/suppliers', { name: 'Wholesale Mart' }).expect(201)).body._id;
    const r = await api().post('/api/v1/purchases', { supplierId: sup, items: [{ productId: sugar, qty: 10, unitCost: 120 }, { name: 'Rice', qty: 25, unitCost: 300 }] }).expect(201);
    expect(r.body.total).toBe(10 * 120 + 25 * 300);
    expect((await api().get(`/api/v1/products/${sugar}`)).body.stockQty).toBe(26);
    const rice = (await api().get('/api/v1/products?q=rice')).body.items[0];
    expect(rice.stockQty).toBe(25);
  });

  it('records an expense in a known category only', async () => {
    await api().post('/api/v1/expenses', { category: 'electricity', amount: 3500, note: 'December bill' }).expect(201);
    await api().post('/api/v1/expenses', { category: 'yacht', amount: 1 }).expect(400);
    const r = await api().get('/api/v1/expenses').expect(200);
    expect(r.body.items).toHaveLength(1);
  });
});

describe('reports (answers come from MongoDB)', () => {
  it('daily sales: today\'s invoices and payments', async () => {
    const r = await api().get('/api/v1/reports/daily-sales').expect(200);
    // INV1 12000-500 discount, INV2 1600, INV3 50, INV4 1000
    expect(r.body).toMatchObject({ salesTotal: 11500 + 1600 + 50 + 1000, invoiceCount: 4, paymentsReceived: 12500, paymentCount: 3 });
  });

  it('pending dues: who still owes money', async () => {
    const r = await api().get('/api/v1/reports/pending-dues').expect(200);
    expect(r.body.totalDue).toBe(1650);
    expect(r.body.customers.map((c: { customerName: string; due: number }) => [c.customerName, c.due])).toEqual([['Sana', 1600], ['Walk-in', 50]]);
  });

  it('best customer this month', async () => {
    const r = await api().get('/api/v1/reports/best-customers?period=month').expect(200);
    expect(r.body.customers[0]).toMatchObject({ customerName: 'Ahmed', spent: 12500, invoices: 2 });
  });

  it('inventory report with low-stock flags and stock value', async () => {
    const r = await api().get('/api/v1/reports/inventory').expect(200);
    const s = r.body.items.find((i: { name: string }) => i.name === 'Sugar');
    expect(s).toMatchObject({ stockQty: 26, price: 150, stockValue: 3900, lowStock: false });
    expect(r.body.items.find((i: { name: string }) => i.name === 'Rice').price).toBeNull();
  });

  it('daily summary combines sales, payments, expenses, purchases, dues and stock', async () => {
    const r = await api().get('/api/v1/reports/daily-summary').expect(200);
    expect(r.body).toMatchObject({ salesTotal: 14150, paymentsReceived: 12500, expensesTotal: 3500, purchasesTotal: 8700, pendingDuesTotal: 1650, newCustomers: 3 });
  });

  it('dashboard summary', async () => {
    const r = await api().get('/api/v1/dashboard/summary').expect(200);
    expect(r.body.today.salesTotal).toBe(14150);
    expect(r.body.dues.totalDue).toBe(1650);
  });

  it('a different business sees none of these numbers', async () => {
    const C = await onboardedOwner('Empty Shop');
    const r = await call(C).get('/api/v1/reports/daily-summary').expect(200);
    expect(r.body).toMatchObject({ salesTotal: 0, paymentsReceived: 0, expensesTotal: 0, pendingDuesTotal: 0, newCustomers: 0 });
  });
});
