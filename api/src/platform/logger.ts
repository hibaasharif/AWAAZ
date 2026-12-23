// Structured JSON logs (pino). Every line carries the requestId from the context so a request
// can be followed across the API and Kafka workers. Phone numbers are masked; secrets are redacted.
import pino from 'pino';
import { config } from '../config';
import { getContext } from './context';

/** +923001234567 -> +92300****567 */
export function maskPhone(phone: string | undefined | null): string {
  if (!phone) return '';
  return phone.length <= 7 ? '****' : `${phone.slice(0, 6)}****${phone.slice(-3)}`;
}

// Any value that looks like a Pakistani mobile number inside a log string is masked as a safety net.
const PHONE_RE = /(\+?92|0)3\d{2}[-\s]?\d{7}/g;
export const scrubPhones = (s: string) => s.replace(PHONE_RE, (m) => maskPhone(m.replace(/[-\s]/g, '')));

export const logger = pino({
  level: config.isTest ? 'silent' : config.LOG_LEVEL,
  base: { service: 'awaaz-api' },
  redact: {
    paths: ['req.headers.authorization', 'req.headers.cookie', '*.password', '*.otp', '*.code', '*.refreshToken', '*.accessToken', '*.phone', 'phone'],
    censor: '[redacted]',
  },
  mixin() {
    const ctx = getContext();
    return ctx ? { requestId: ctx.requestId, tenantId: ctx.tenantId } : {};
  },
  hooks: {
    logMethod(args, method) {
      method.apply(this, args.map((a) => (typeof a === 'string' ? scrubPhones(a) : a)) as Parameters<typeof method>);
    },
  },
  transport: config.NODE_ENV === 'development' ? { target: 'pino-pretty', options: { colorize: true, translateTime: 'SYS:HH:MM:ss' } } : undefined,
});
