import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from '../../config';
import { AppError, Errors } from '../../platform/errors';
import { hitCounter } from '../../platform/redis';
import { logger, maskPhone } from '../../platform/logger';
import { User } from '../users/user.model';
import { Business } from '../businesses/business.model';
import { OtpRecord, RefreshToken } from './auth.models';
import { otpSender } from './otpSender';
import type { Role } from '../../platform/context';

const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
const otpHash = (phone: string, role: string, code: string) =>
  crypto.createHmac('sha256', config.OTP_SECRET).update(`${phone}:${role}:${code}`).digest('hex');

// ---------------------------------------------------------------- OTP
export async function requestOtp(phone: string, role: Role) {
  // Per-phone limit (Redis, falls back to memory). Per-IP limit is applied by middleware.
  const n = await hitCounter(`otp:rl:${sha256(phone)}`, config.OTP_REQUEST_WINDOW_SEC);
  if (n > config.OTP_MAX_REQUESTS_PER_WINDOW) throw Errors.tooMany('Too many codes requested for this number. Try again later.');

  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  await OtpRecord.findOneAndUpdate(
    { phone, role },
    { codeHash: otpHash(phone, role, code), attempts: 0, expiresAt: new Date(Date.now() + config.OTP_TTL_SEC * 1000) },
    { upsert: true },
  );
  await otpSender.send(phone, code);
  logger.info({ phone: maskPhone(phone), role }, 'otp issued');
  return { expiresInSec: config.OTP_TTL_SEC };
}

async function checkOtp(phone: string, role: Role, code: string) {
  const rec = await OtpRecord.findOne({ phone, role });
  if (!rec || rec.expiresAt < new Date()) throw new AppError(401, 'OTP_INVALID', 'Code is wrong or has expired. Request a new one.');
  if (rec.attempts >= config.OTP_MAX_ATTEMPTS) {
    await rec.deleteOne();
    throw new AppError(429, 'OTP_LOCKED', 'Too many wrong attempts. Request a new code.');
  }
  const ok = crypto.timingSafeEqual(Buffer.from(rec.codeHash, 'hex'), Buffer.from(otpHash(phone, role, code), 'hex'));
  if (!ok) {
    rec.attempts += 1;
    await rec.save();
    const left = config.OTP_MAX_ATTEMPTS - rec.attempts;
    throw new AppError(401, 'OTP_INVALID', `Wrong code. ${left} attempt(s) left.`, { attemptsLeft: left });
  }
  await rec.deleteOne(); // single use
}

// ---------------------------------------------------------------- tokens
export interface AccessClaims { sub: string; role: Role; tid?: string; phone?: string }

function signAccess(claims: AccessClaims) {
  return jwt.sign(claims, config.JWT_SECRET, {
    algorithm: 'HS256', expiresIn: config.ACCESS_TOKEN_TTL_SEC, issuer: config.JWT_ISSUER, audience: config.JWT_AUDIENCE,
  });
}

export function verifyAccess(token: string): AccessClaims {
  return jwt.verify(token, config.JWT_SECRET, {
    algorithms: ['HS256'], issuer: config.JWT_ISSUER, audience: config.JWT_AUDIENCE,
  }) as AccessClaims;
}

async function issueTokens(user: { _id: unknown; role: string; tenantId?: unknown; phone: string }, family: string = crypto.randomUUID()) {
  const claims: AccessClaims = { sub: String(user._id), role: user.role as Role };
  if (user.role === 'owner') claims.tid = String(user.tenantId);
  else claims.phone = user.phone; // customer portal is scoped by the verified phone
  const refreshToken = crypto.randomBytes(32).toString('base64url');
  await RefreshToken.create({
    userId: user._id, tokenHash: sha256(refreshToken), family,
    expiresAt: new Date(Date.now() + config.REFRESH_TOKEN_TTL_DAYS * 86400_000),
  });
  return { accessToken: signAccess(claims), refreshToken, expiresInSec: config.ACCESS_TOKEN_TTL_SEC, role: claims.role };
}

// ---------------------------------------------------------------- login
export async function verifyOtpAndLogin(phone: string, role: Role, code: string) {
  await checkOtp(phone, role, code);

  let user = await User.findOne({ phone, role });
  let isNew = false;
  if (!user) {
    isNew = true;
    user = new User({ phone, role });
    if (role === 'owner') {
      // A new owner phone creates a new business (= new tenant).
      const business = await Business.create({ ownerUserId: user._id });
      user.tenantId = business._id;
    }
  }
  user.lastLoginAt = new Date();
  await user.save();

  let onboarded = true;
  if (role === 'owner') onboarded = Boolean((await Business.findById(user.tenantId).lean())?.onboarded);
  logger.info({ phone: maskPhone(phone), role, isNew }, 'login');
  return { ...(await issueTokens(user)), isNew, onboarded };
}

export async function refresh(refreshToken: string) {
  const rec = await RefreshToken.findOne({ tokenHash: sha256(refreshToken) });
  if (!rec || rec.expiresAt < new Date()) throw Errors.unauthorized('Session expired, please log in again');
  if (rec.revokedAt) {
    // Reuse of a rotated token => it was probably stolen: revoke the whole family.
    await RefreshToken.updateMany({ family: rec.family, revokedAt: null }, { revokedAt: new Date() });
    logger.warn({ family: rec.family }, 'refresh token reuse detected');
    throw Errors.unauthorized('Session revoked, please log in again');
  }
  rec.revokedAt = new Date();
  await rec.save();
  const user = await User.findById(rec.userId);
  if (!user) throw Errors.unauthorized();
  return issueTokens(user, rec.family);
}

export async function logout(refreshToken: string) {
  await RefreshToken.updateOne({ tokenHash: sha256(refreshToken), revokedAt: null }, { revokedAt: new Date() });
}
