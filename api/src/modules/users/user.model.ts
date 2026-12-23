// A user is a phone number with a role. The same phone may be an owner of one business
// and a customer of others, so uniqueness is on (phone, role). Not tenant-scoped: login happens
// before any tenant is known.
import { Schema, model, type InferSchemaType, Types } from 'mongoose';

export const ROLES = ['owner', 'customer'] as const;

const userSchema = new Schema(
  {
    phone: { type: String, required: true },
    role: { type: String, enum: ROLES, required: true },
    tenantId: { type: Schema.Types.ObjectId, ref: 'Business' }, // owners only
    displayLanguage: { type: String },                             // customers may choose a UI language
    lastLoginAt: { type: Date },
  },
  { timestamps: true },
);
userSchema.index({ phone: 1, role: 1 }, { unique: true });

export type UserDoc = InferSchemaType<typeof userSchema> & { _id: Types.ObjectId };
export const User = model('User', userSchema);
