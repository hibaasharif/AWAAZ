import request from 'supertest';
import { createApp } from '../src/app';
import { otpSender, type MemoryOtpSender } from '../src/modules/auth/otpSender';

export const app = createApp();
export const sentCodes = otpSender as MemoryOtpSender;

let seq = 1000000;
/** A fresh, valid, unique Pakistani mobile number for each call. */
export const newPhone = () => `0300${String(seq++).padStart(7, '0')}`;
export const e164 = (local: string) => `+92${local.slice(1)}`;

export async function login(role: 'owner' | 'customer', phone = newPhone()) {
  await request(app).post('/api/v1/auth/otp/request').send({ phone, role }).expect(200);
  const code = sentCodes.last.get(e164(phone))!;
  const res = await request(app).post('/api/v1/auth/otp/verify').send({ phone, role, code }).expect(200);
  return { phone, ...res.body } as { phone: string; accessToken: string; refreshToken: string; isNew: boolean; onboarded: boolean };
}

/** Owner who has finished onboarding. */
export async function onboardedOwner(name = 'Test Store') {
  const o = await login('owner');
  const auth = { Authorization: `Bearer ${o.accessToken}` };
  await request(app).put('/api/v1/business/language').set(auth).send({ language: 'ur' }).expect(200);
  await request(app).put('/api/v1/business/name').set(auth).send({ name }).expect(200);
  return { ...o, auth };
}
