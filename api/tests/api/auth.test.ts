import { describe, it, expect } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { app, login, newPhone, e164, sentCodes } from '../helpers';
import { OtpRecord } from '../../src/modules/auth/auth.models';
import { Business } from '../../src/modules/businesses/business.model';
import { User } from '../../src/modules/users/user.model';

const req = () => request(app);
const otp = (phone: string, role = 'owner') => req().post('/api/v1/auth/otp/request').send({ phone, role });
const verify = (phone: string, code: string, role = 'owner') => req().post('/api/v1/auth/otp/verify').send({ phone, role, code });

describe('OTP login', () => {
  it('rejects an invalid phone number', async () => {
    const r = await otp('12345').expect(400);
    expect(r.body.error.code).toBe('BAD_REQUEST');
  });

  it('issues a 6-digit code that is stored only as a hash', async () => {
    const phone = newPhone();
    await otp(phone).expect(200);
    const code = sentCodes.last.get(e164(phone))!;
    expect(code).toMatch(/^\d{6}$/);
    const rec = await OtpRecord.findOne({ phone: e164(phone) }).lean();
    expect(rec!.codeHash).toHaveLength(64);
    expect(JSON.stringify(rec)).not.toContain(code);
    expect(rec!.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('first owner login creates a new business; second login reuses it', async () => {
    const phone = newPhone();
    const first = await login('owner', phone);
    expect(first.isNew).toBe(true);
    expect(first.onboarded).toBe(false);
    const claims = jwt.decode(first.accessToken) as { tid: string; role: string };
    expect(claims.role).toBe('owner');
    expect(await Business.exists({ _id: claims.tid })).toBeTruthy();
    const second = await login('owner', phone);
    expect(second.isNew).toBe(false);
    expect((jwt.decode(second.accessToken) as { tid: string }).tid).toBe(claims.tid);
  });

  it('a wrong code counts an attempt; the code locks after 5 wrong attempts', async () => {
    const phone = newPhone();
    await otp(phone).expect(200);
    const good = sentCodes.last.get(e164(phone))!;
    const bad = good === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) {
      const r = await verify(phone, bad).expect(401);
      expect(r.body.error.details.attemptsLeft).toBe(4 - i);
    }
    const locked = await verify(phone, good).expect(429);
    expect(locked.body.error.code).toBe('OTP_LOCKED');
    expect(await OtpRecord.exists({ phone: e164(phone) })).toBeNull();
  });

  it('an expired code is rejected', async () => {
    const phone = newPhone();
    await otp(phone).expect(200);
    await OtpRecord.updateOne({ phone: e164(phone) }, { expiresAt: new Date(Date.now() - 1000) });
    await verify(phone, sentCodes.last.get(e164(phone))!).expect(401);
  });

  it('a code can be used only once', async () => {
    const phone = newPhone();
    await otp(phone).expect(200);
    const code = sentCodes.last.get(e164(phone))!;
    await verify(phone, code).expect(200);
    await verify(phone, code).expect(401);
  });

  it('rate-limits code requests per phone', async () => {
    const phone = newPhone();
    await otp(phone).expect(200);
    await otp(phone).expect(200);
    await otp(phone).expect(200);
    const r = await otp(phone).expect(429);
    expect(r.body.error.code).toBe('RATE_LIMITED');
  });

  it('customer login does not create a business', async () => {
    const c = await login('customer');
    const claims = jwt.decode(c.accessToken) as { tid?: string; role: string; phone: string };
    expect(claims.role).toBe('customer');
    expect(claims.tid).toBeUndefined();
    expect(claims.phone).toBe(e164(c.phone));
    expect(await User.countDocuments({ phone: e164(c.phone), role: 'customer' })).toBe(1);
  });
});

describe('JWT and refresh tokens', () => {
  it('rejects missing, malformed, wrongly signed, alg=none and wrong-audience tokens', async () => {
    await req().get('/api/v1/me').expect(401);
    await req().get('/api/v1/me').set('Authorization', 'Bearer not-a-jwt').expect(401);
    const forged = jwt.sign({ sub: 'x', role: 'owner', tid: '0'.repeat(24) }, 'wrong-secret-wrong-secret-wrong-secret!!', { issuer: 'awaaz-api', audience: 'awaaz-clients' });
    await req().get('/api/v1/me').set('Authorization', `Bearer ${forged}`).expect(401);
    const none = jwt.sign({ sub: 'x', role: 'owner', tid: '0'.repeat(24) }, '', { algorithm: 'none' } as jwt.SignOptions);
    await req().get('/api/v1/me').set('Authorization', `Bearer ${none}`).expect(401);
    const wrongAud = jwt.sign({ sub: 'x', role: 'owner', tid: '0'.repeat(24) }, process.env.JWT_SECRET!, { issuer: 'awaaz-api', audience: 'someone-else' });
    await req().get('/api/v1/me').set('Authorization', `Bearer ${wrongAud}`).expect(401);
  });

  it('rejects an expired access token', async () => {
    const expired = jwt.sign({ sub: 'x', role: 'owner', tid: '0'.repeat(24), exp: Math.floor(Date.now() / 1000) - 10 }, process.env.JWT_SECRET!, { issuer: 'awaaz-api', audience: 'awaaz-clients' });
    await req().get('/api/v1/me').set('Authorization', `Bearer ${expired}`).expect(401);
  });

  it('rotates refresh tokens and revokes the family when an old one is reused', async () => {
    const o = await login('owner');
    const r1 = await req().post('/api/v1/auth/refresh').send({ refreshToken: o.refreshToken }).expect(200);
    expect(r1.body.refreshToken).not.toBe(o.refreshToken);
    await req().post('/api/v1/auth/refresh').send({ refreshToken: o.refreshToken }).expect(401); // reuse
    await req().post('/api/v1/auth/refresh').send({ refreshToken: r1.body.refreshToken }).expect(401); // family revoked
  });

  it('logout revokes the refresh token', async () => {
    const o = await login('owner');
    await req().post('/api/v1/auth/logout').send({ refreshToken: o.refreshToken }).expect(204);
    await req().post('/api/v1/auth/refresh').send({ refreshToken: o.refreshToken }).expect(401);
  });
});

describe('role-based access and onboarding', () => {
  it('a customer cannot use owner endpoints', async () => {
    const c = await login('customer');
    const auth = { Authorization: `Bearer ${c.accessToken}` };
    await req().get('/api/v1/customers').set(auth).expect(403);
    await req().put('/api/v1/business/language').set(auth).send({ language: 'ur' }).expect(403);
  });

  it('onboarding: language (one of six) then spoken name', async () => {
    const o = await login('owner');
    const auth = { Authorization: `Bearer ${o.accessToken}` };
    await req().put('/api/v1/business/name').set(auth).send({ name: 'Riaz Tailors' }).expect(400); // language first
    await req().put('/api/v1/business/language').set(auth).send({ language: 'xx' }).expect(400);
    await req().put('/api/v1/business/language').set(auth).send({ language: 'pa' }).expect(200);
    await req().put('/api/v1/business/name').set(auth).send({ name: 'Riaz Tailors', transcript: 'ریاض ٹیلرز' }).expect(200);
    const me = await req().get('/api/v1/me').set(auth).expect(200);
    expect(me.body.business).toMatchObject({ name: 'Riaz Tailors', language: 'pa', onboarded: true });
    const again = await login('owner', o.phone);
    expect(again.onboarded).toBe(true);
  });
});
