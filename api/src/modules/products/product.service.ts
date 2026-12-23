import { isValidObjectId, type ClientSession, type Types } from 'mongoose';
import { Product, InventoryTransaction } from './product.model';
import { Errors, AppError } from '../../platform/errors';
import { escapeRegex, normalizeName } from '../../platform/text';
import { publishDomainEvent } from '../../platform/events';
import { inTransaction } from '../../platform/tx';

type Unit = (typeof import('./product.model').UNITS)[number];

export async function createProduct(input: { name: string; unit?: Unit; price?: number; stockQty?: number; lowStockThreshold?: number }) {
  if (await Product.exists({ nameNormalized: normalizeName(input.name) })) throw Errors.conflict(`Product "${input.name}" already exists`);
  const { stockQty = 0, ...rest } = input;
  const p = await inTransaction(async (session) => {
    const [doc] = await Product.create([{ ...rest, stockQty: 0 }], { session });
    if (stockQty > 0) await changeStock(doc._id, stockQty, 'add', { reason: 'opening stock', session });
    return Product.findById(doc._id).session(session).lean();
  });
  await publishDomainEvent('product.created', { productId: String(p!._id), name: p!.name });
  return p!;
}

export async function updateProduct(id: string, patch: { name?: string; unit?: Unit; price?: number; lowStockThreshold?: number }) {
  const p = isValidObjectId(id) ? await Product.findById(id) : null;
  if (!p) throw Errors.notFound('Product');
  Object.assign(p, patch);
  await p.save();
  await publishDomainEvent('product.updated', { productId: id, fields: Object.keys(patch) });
  return p.toObject();
}

export async function searchProducts(q?: string, limit = 50) {
  const filter = q ? { nameNormalized: { $regex: escapeRegex(normalizeName(q)) } } : {};
  return Product.find(filter).sort({ name: 1 }).limit(limit).lean();
}

export async function getProduct(id: string) {
  return isValidObjectId(id) ? Product.findById(id).lean() : null;
}

/** Exact normalised name first, then prefix (used by invoices, purchases and the voice resolver). */
export async function findProductByName(name: string) {
  const n = normalizeName(name);
  const exact = await Product.find({ nameNormalized: n }).limit(5).lean();
  return exact.length ? exact : Product.find({ nameNormalized: { $regex: `^${escapeRegex(n)}` } }).limit(5).lean();
}

/**
 * Atomic stock change. A reduction only succeeds if enough stock exists (checked inside the same
 * update, so two concurrent sales cannot both take the last item). Writes an inventory transaction.
 */
export async function changeStock(
  productId: Types.ObjectId | string, delta: number, type: 'add' | 'reduce' | 'adjust' | 'sale' | 'purchase',
  opts: { reason?: string; refType?: 'invoice' | 'purchase'; refId?: Types.ObjectId; session?: ClientSession } = {},
) {
  const filter: Record<string, unknown> = { _id: productId };
  if (delta < 0) filter.stockQty = { $gte: -delta };
  const p = await Product.findOneAndUpdate(filter, { $inc: { stockQty: delta } }, { new: true, session: opts.session });
  if (!p) {
    const exists = await Product.findById(productId).session(opts.session ?? null).lean();
    if (!exists) throw Errors.notFound('Product');
    throw new AppError(409, 'INSUFFICIENT_STOCK', `Only ${exists.stockQty} ${exists.unit} of ${exists.name} in stock`, { available: exists.stockQty, product: exists.name });
  }
  await InventoryTransaction.create([{
    productId: p._id, productName: p.name, type, qtyChange: delta, qtyAfter: p.stockQty, reason: opts.reason, refType: opts.refType, refId: opts.refId,
  }], { session: opts.session });
  return p.toObject();
}

/** Voice/REST actions stock.add / stock.reduce / stock.adjust. "adjust" sets the counted quantity. */
export async function stockAction(action: 'add' | 'reduce' | 'adjust', productId: string, qty: number, extra: { reason?: string; unitPrice?: number } = {}) {
  const product = await getProduct(productId);
  if (!product) throw Errors.notFound('Product');
  const delta = action === 'add' ? qty : action === 'reduce' ? -qty : qty - product.stockQty;
  const updated = await inTransaction(async (session) => {
    const p = delta === 0 ? product : await changeStock(product._id, delta, action, { reason: extra.reason, session });
    // "Add 50 packets of tea at Rs 400 each" also sets the price.
    if (extra.unitPrice !== undefined) await Product.updateOne({ _id: product._id }, { price: extra.unitPrice }, { session });
    return (await Product.findById(product._id).session(session).lean()) ?? p;
  });
  await publishDomainEvent('stock.changed', { productId, action, delta, qtyAfter: updated!.stockQty });
  return updated!;
}

export async function listInventoryTransactions(productId?: string, limit = 50) {
  const filter = productId ? { productId } : {};
  return InventoryTransaction.find(filter).sort({ createdAt: -1 }).limit(limit).lean();
}
