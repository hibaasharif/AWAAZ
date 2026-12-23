import { Router } from 'express';
import { z } from 'zod';
import { parse } from '../../platform/validate';
import { normalizePhone } from './phone';
import * as auth from './auth.service';

const phoneField = z.string().max(20).transform((v, ctx) => {
  const p = normalizePhone(v);
  if (!p) { ctx.addIssue({ code: 'custom', message: 'Enter a Pakistani mobile number like 03001234567' }); return z.NEVER; }
  return p;
});
const roleField = z.enum(['owner', 'customer']);

export const authRouter = Router();

authRouter.post('/otp/request', async (req, res) => {
  const { phone, role } = parse(z.object({ phone: phoneField, role: roleField }), req.body);
  res.json(await auth.requestOtp(phone, role));
});

authRouter.post('/otp/verify', async (req, res) => {
  const { phone, role, code } = parse(z.object({ phone: phoneField, role: roleField, code: z.string().regex(/^\d{6}$/) }), req.body);
  res.json(await auth.verifyOtpAndLogin(phone, role, code));
});

authRouter.post('/refresh', async (req, res) => {
  const { refreshToken } = parse(z.object({ refreshToken: z.string().min(20).max(200) }), req.body);
  res.json(await auth.refresh(refreshToken));
});

authRouter.post('/logout', async (req, res) => {
  const { refreshToken } = parse(z.object({ refreshToken: z.string().min(20).max(200) }), req.body);
  await auth.logout(refreshToken);
  res.status(204).end();
});
