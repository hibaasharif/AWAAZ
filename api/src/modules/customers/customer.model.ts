import { Schema, model, type InferSchemaType, Types } from 'mongoose';
import { tenantPlugin } from '../tenancy/tenantPlugin';
import { normalizeName } from '../../platform/text';

const customerSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    nameNormalized: { type: String, required: true },  // for matching spoken names ("Ahmed sahib" ~ "ahmed")
    phone: { type: String, required: true },             // E.164; links the customer to their portal login
    notes: { type: String, maxlength: 300 },
  },
  { timestamps: true },
);
customerSchema.plugin(tenantPlugin);
// Uniqueness is per tenant: two businesses may both have a customer with the same phone.
// partialFilterExpression avoids conflicts if legacy pre-migration records lack a phone.
customerSchema.index({ tenantId: 1, phone: 1 }, { unique: true, partialFilterExpression: { phone: { $type: 'string' } } });
customerSchema.index({ tenantId: 1, nameNormalized: 1 });
customerSchema.pre('validate', function () { if (this.name) this.nameNormalized = normalizeName(this.name); });

export type CustomerDoc = InferSchemaType<typeof customerSchema> & { _id: Types.ObjectId; tenantId: Types.ObjectId };
export const Customer = model('Customer', customerSchema);
