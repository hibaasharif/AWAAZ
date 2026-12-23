// OTP delivery is behind an interface so a real SMS gateway can be plugged in later
// without touching the auth logic. Nothing in this project sends a real SMS.
import { logger, maskPhone } from '../../platform/logger';
import { config } from '../../config';

export interface OtpSender {
  send(phone: string, code: string): Promise<void>;
}

/** Development: prints the code to the server console (as the assignment requires). */
export class ConsoleOtpSender implements OtpSender {
  async send(phone: string, code: string) {
    // Deliberately console.log, not the structured logger: the code must be visible to the developer
    // but must never end up in log files.
    console.log(`\n  [DEV OTP] ${maskPhone(phone)} -> ${code}\n`);
  }
}

/** Tests: keeps the last code per phone in memory. */
export class MemoryOtpSender implements OtpSender {
  last = new Map<string, string>();
  async send(phone: string, code: string) { this.last.set(phone, code); }
}

/** Placeholder for a future provider (e.g. an SMS API). */
export class SmsOtpSender implements OtpSender {
  async send(phone: string): Promise<void> {
    logger.error({ phone: maskPhone(phone) }, 'SMS provider not configured');
    throw new Error('SMS provider not configured');
  }
}

export let otpSender: OtpSender = config.isTest ? new MemoryOtpSender() : new ConsoleOtpSender();
export const setOtpSender = (s: OtpSender) => { otpSender = s; };
