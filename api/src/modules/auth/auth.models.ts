import { Schema, model } from 'mongoose';

// One active OTP per (phone, role). The code itself is never stored, only an HMAC of it.
const otpSchema = new Schema({
  phone: { type: String, required: true },
  role: { type: String, required: true },
  codeHash: { type: String, required: true },
  attempts: { type: Number, default: 0 },
  expiresAt: { type: Date, required: true },
});
otpSchema.index({ phone: 1, role: 1 }, { unique: true });
otpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 }); // MongoDB TTL removes expired codes
export const OtpRecord = model('OtpRecord', otpSchema, 'otpRecords');

// Refresh tokens are opaque random strings; only their SHA-256 is stored.
// `family` links a chain of rotated tokens so a reused (stolen) token revokes the whole chain.
const refreshSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  tokenHash: { type: String, required: true, unique: true },
  family: { type: String, required: true, index: true },
  expiresAt: { type: Date, required: true },
  revokedAt: { type: Date },
});
refreshSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const RefreshToken = model('RefreshToken', refreshSchema, 'refreshTokens');
