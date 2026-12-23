// Suppliers, products and inventory (stock.add / stock.reduce / stock.adjust).
import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { app, onboardedOwner } from '../helpers';
import { recentEvents } from '../../src/platform/events';

let O: Awaited<ReturnType<typeof onboardedOwner>>;
const api = () => ({
  get: (u: string) => request(app).get(u).set(O.auth),
  post: (u: string, b: object) => request(app).post(u).set(O.auth).send(b),
  patch: (u: string, b: object) => request(app).patch(u).set(O.auth).send(b),
});

describe('suppliers', () => {
  beforeAll(async () => { O = await onboardedOwner('Catalogue Store'); });

  it('creates, searches and refuses a duplicate phone', async () => {
    const s = await api().post('/api/v1/suppliers', { name: 'Lipton Distributor', phone: '0321-5550001' }).expect(201);
    expect(s.body.phone).toBe('+923215550001');
    await api().post('/api/v1/suppliers', { name: 'Other', phone: '03215550001' }).expect(409);
    const r = await api().get('/api/v1/suppliers?q=lipton').expect(200);
    expect(r.body.items).toHaveLength(1);
    await api().get(`/api/v1/suppliers/${s.body._id}`).expect(200);
  });

  it('validates input', async () => {
    await api().post('/api/v1/suppliers', { name: '' }).expect(400);
    await api().post('/api/v1/suppliers', { name: 'X', phone: '123' }).expect(400);
  });
});

describe('products', () => {
  it('creates a product with opening stock (recorded as a stock transaction)', async () => {
    const p = await api().post('/api/v1/products', { name: 'Tea', unit: 'packet', price: 400, stockQty: 10 }).expect(201);
    expect(p.body).toMatchObject({ name: 'Tea', unit: 'packet', price: 400, stockQty: 10 });
    const tx = await api().get(`/api/v1/inventory/transactions?productId=${p.body._id}`).expect(200);
    expect(tx.body.items[0]).toMatchObject({ type: 'add', qtyChange: 10, qtyAfter: 10 });
  });

  it('refuses a duplicate name in the same business (normalised)', async () => {
    await api().post('/api/v1/products', { name: '  TEA ' }).expect(409);
  });

  it('updates price and searches', async () => {
    const [tea] = (await api().get('/api/v1/products?q=te').expect(200)).body.items;
    const u = await api().patch(`/api/v1/products/${tea._id}`, { price: 420 }).expect(200);
    expect(u.body.price).toBe(420);
    await api().patch(`/api/v1/products/${tea._id}`, {}).expect(400);
    expect(recentEvents.some((e) => e.type === 'product.updated')).toBe(true);
  });
});

describe('inventory', () => {
  let tea: { _id: string };
  beforeAll(async () => { [tea] = (await api().get('/api/v1/products?q=tea')).body.items; });

  it('stock.add with a price ("add 50 packets of tea at Rs 400 each")', async () => {
    const r = await api().post('/api/v1/inventory/stock', { productId: tea._id, action: 'add', qty: 50, unitPrice: 400 }).expect(200);
    expect(r.body).toMatchObject({ stockQty: 60, price: 400 });
  });

  it('stock.reduce, and refuses taking more than is in stock', async () => {
    const r = await api().post('/api/v1/inventory/stock', { productId: tea._id, action: 'reduce', qty: 5, reason: 'damaged' }).expect(200);
    expect(r.body.stockQty).toBe(55);
    const bad = await api().post('/api/v1/inventory/stock', { productId: tea._id, action: 'reduce', qty: 1000 }).expect(409);
    expect(bad.body.error).toMatchObject({ code: 'INSUFFICIENT_STOCK', details: { available: 55 } });
  });

  it('stock.adjust sets the counted quantity and records the difference', async () => {
    const r = await api().post('/api/v1/inventory/stock', { productId: tea._id, action: 'adjust', qty: 50 }).expect(200);
    expect(r.body.stockQty).toBe(50);
    const tx = await api().get(`/api/v1/inventory/transactions?productId=${tea._id}&limit=1`).expect(200);
    expect(tx.body.items[0]).toMatchObject({ type: 'adjust', qtyChange: -5, qtyAfter: 50 });
  });

  it('rejects zero/negative quantities and unknown products', async () => {
    await api().post('/api/v1/inventory/stock', { productId: tea._id, action: 'add', qty: 0 }).expect(400);
    await api().post('/api/v1/inventory/stock', { productId: tea._id, action: 'add', qty: -3 }).expect(400);
    await api().post('/api/v1/inventory/stock', { productId: '0123456789abcdef01234567', action: 'add', qty: 1 }).expect(404);
  });
});
