// Unit tests for the tenant plugin: the single place where tenant isolation is enforced.
import { describe, it, expect, beforeAll } from 'vitest';
import { Types } from 'mongoose';
import { Customer } from '../../src/modules/customers/customer.model';
import { runWithContext, runWithTenant } from '../../src/platform/context';

const A = new Types.ObjectId().toString();
const B = new Types.ObjectId().toString();
// Mongoose queries are lazy: they must be awaited INSIDE the context, hence the async wrapper.
const asA = <T>(fn: () => PromiseLike<T>) => runWithTenant(A, 'test-a', async () => await fn());
const asB = <T>(fn: () => PromiseLike<T>) => runWithTenant(B, 'test-b', async () => await fn());

describe('tenantPlugin', () => {
  beforeAll(async () => {
    await asA(() => Customer.create({ name: 'Ahmed A', phone: '+923001110001' }));
    await asB(() => Customer.create({ name: 'Ahmed B', phone: '+923001110001' })); // same phone, other tenant: allowed
  });

  it('stamps tenantId from context on save', async () => {
    const c = await asA(() => Customer.create({ name: 'Bilal', phone: '+923001110002' }));
    expect(String(c.tenantId)).toBe(A);
  });

  it('fails closed: query without tenant context is refused', async () => {
    await expect(Customer.find({}).exec()).rejects.toMatchObject({ code: 'TENANT_CONTEXT_MISSING' });
    await expect(runWithContext({ requestId: 'no-tenant' }, () => Customer.countDocuments({}).exec())).rejects.toMatchObject({ code: 'TENANT_CONTEXT_MISSING' });
  });

  it('fails closed: save without tenant context is refused', async () => {
    await expect(Customer.create({ name: 'Orphan', phone: '+923001110003' })).rejects.toMatchObject({ code: 'TENANT_CONTEXT_MISSING' });
  });

  it('only returns the current tenant\'s documents', async () => {
    const a = await asA(() => Customer.find({ phone: '+923001110001' }).lean());
    expect(a).toHaveLength(1);
    expect(a[0].name).toBe('Ahmed A');
  });

  it('refuses a filter that names another tenant', async () => {
    await expect(asA(() => Customer.find({ tenantId: B }).exec())).rejects.toMatchObject({ code: 'CROSS_TENANT_QUERY' });
  });

  it('cannot update or delete another tenant\'s document by id', async () => {
    const b = await asB(() => Customer.findOne({ name: 'Ahmed B' }).lean());
    const upd = await asA(() => Customer.updateOne({ _id: b!._id }, { name: 'Hacked' }));
    expect(upd.matchedCount).toBe(0);
    const del = await asA(() => Customer.deleteOne({ _id: b!._id }));
    expect(del.deletedCount).toBe(0);
    expect((await asB(() => Customer.findById(b!._id).lean()))!.name).toBe('Ahmed B');
  });

  it('refuses moving a document to another tenant', async () => {
    await expect(asA(() => Customer.updateOne({ name: 'Bilal' }, { $set: { tenantId: B } }).exec())).rejects.toMatchObject({ code: 'CROSS_TENANT_UPDATE' });
  });

  it('scopes aggregate pipelines', async () => {
    const rows = await asA(() => Customer.aggregate([{ $group: { _id: null, n: { $sum: 1 } } }]));
    const all = await asA(() => Customer.countDocuments());
    expect(rows[0].n).toBe(all);
    expect(await asB(() => Customer.countDocuments())).toBe(1);
  });

  it('stamps insertMany and refuses foreign tenantId in it', async () => {
    const docs = await asA(() => Customer.insertMany([{ name: 'X1', nameNormalized: 'x1', phone: '+923001110004' }]));
    expect(String(docs[0].tenantId)).toBe(A);
    await expect(asA(() => Customer.insertMany([{ name: 'X2', nameNormalized: 'x2', phone: '+923001110005', tenantId: B }]))).rejects.toMatchObject({ code: 'CROSS_TENANT_WRITE' });
  });

  it('refuses unsafe operations (bulkWrite, estimatedDocumentCount)', async () => {
    await expect(asA(() => Customer.bulkWrite([{ deleteMany: { filter: {} } }]))).rejects.toMatchObject({ code: 'UNSAFE_OPERATION' });
    await expect(asA(() => Customer.estimatedDocumentCount().exec())).rejects.toMatchObject({ code: 'UNSAFE_OPERATION' });
  });

  it('enforces per-tenant uniqueness', async () => {
    await expect(asA(() => Customer.create({ name: 'Dup', phone: '+923001110001' }))).rejects.toMatchObject({ code: 11000 });
  });

  it('customer scope requires a customer login', async () => {
    await expect(asA(() => Customer.find({}).setOptions({ scope: 'customer' }).exec())).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
