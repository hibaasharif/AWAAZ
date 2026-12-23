// The business IS the tenant: its _id is the tenantId on every tenant-owned record.
import { Schema, model, type InferSchemaType, Types } from 'mongoose';

// Language codes (ISO 639-3 where 639-1 does not exist): Urdu, Punjabi (Shahmukhi), Pashto, Balochi, Sindhi, Saraiki.
export const LANGUAGES = ['ur', 'pa', 'ps', 'bal', 'sd', 'skr'] as const;
export type Language = (typeof LANGUAGES)[number];

const businessSchema = new Schema(
  {
    ownerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    name: { type: String, trim: true, maxlength: 120 },
    nameTranscript: { type: String, maxlength: 300 },   // what the owner actually said
    language: { type: String, enum: LANGUAGES },
    onboarded: { type: Boolean, default: false },
    invoiceSeq: { type: Number, default: 0 },          // atomic per-tenant invoice counter
    receiptSeq: { type: Number, default: 0 },          // atomic per-tenant outgoing payment receipt counter
  },
  { timestamps: true },
);

export type BusinessDoc = InferSchemaType<typeof businessSchema> & { _id: Types.ObjectId };
export const Business = model('Business', businessSchema);
