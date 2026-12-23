import { Schema, model } from 'mongoose';
import { tenantPlugin } from '../tenancy/tenantPlugin';
import { normalizeName } from '../../platform/text';

export const UNITS = ['piece', 'packet', 'kg', 'gram', 'litre', 'metre', 'dozen', 'box', 'bag', 'bottle', 'suit'] as const;

const productSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    nameNormalized: { type: String, required: true },
    unit: { type: String, enum: UNITS, default: 'piece' },
    price: { type: Number, min: 0 },            // selling price per unit (Rs); optional until known
    stockQty: { type: Number, default: 0, min: 0 },
    lowStockThreshold: { type: Number, default: 5, min: 0 },
  },
  { timestamps: true },
);
productSchema.plugin(tenantPlugin);
productSchema.index({ tenantId: 1, nameNormalized: 1 }, { unique: true }); // one "tea" per business
productSchema.pre('validate', function () { if (this.name) this.nameNormalized = normalizeName(this.name); });
export const Product = model('Product', productSchema);

// Every stock movement is recorded, so the current stock can always be explained.
const invTxSchema = new Schema(
  {
    productId: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    productName: { type: String, required: true },
    type: { type: String, enum: ['add', 'reduce', 'adjust', 'sale', 'purchase'], required: true },
    qtyChange: { type: Number, required: true },  // signed
    qtyAfter: { type: Number, required: true },
    reason: { type: String, maxlength: 200 },
    refType: { type: String, enum: ['invoice', 'purchase'] },
    refId: { type: Schema.Types.ObjectId },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
invTxSchema.plugin(tenantPlugin);
invTxSchema.index({ tenantId: 1, productId: 1, createdAt: -1 });
export const InventoryTransaction = model('InventoryTransaction', invTxSchema, 'inventoryTransactions');
