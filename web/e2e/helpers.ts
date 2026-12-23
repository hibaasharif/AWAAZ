import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import type { Page } from '@playwright/test';

// SMS is simulated: the API prints each OTP to its console. Under Docker Compose that console is the
// container log (`docker compose logs api`); with `npm run dev` it can be a file (E2E_OTP_LOG).
const LOG = process.env.E2E_OTP_LOG;
const CONTAINER = process.env.E2E_API_CONTAINER ?? 'awaaz-api-1';
export const SHOTS = path.resolve(__dirname, '../../docs/report/screenshots');

const apiConsole = () => (LOG ? fs.readFileSync(LOG, 'utf8') : execSync(`docker logs --since 5m ${CONTAINER}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));

export async function readOtp(phoneTail: string, seen: Set<string>): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const m = [...apiConsole().matchAll(/\[DEV OTP\] \S*?(\d{3}) -> (\d{6})/g)].filter((x) => x[1] === phoneTail && !seen.has(x[2])).pop();
    if (m) return m[2];
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error('OTP not found in the API console');
}
const usedCodes = new Set<string>();

export async function login(page: Page, role: 'owner' | 'customer', phone: string) {
  await page.goto(`/login/${role}`);
  await page.locator('input[inputmode="tel"]').fill(phone);
  await page.getByRole('button', { name: /کوڈ بھیجیں|Send code/ }).click();
  const code = await readOtp(phone.slice(-3), usedCodes);
  usedCodes.add(code);
  await page.locator('input[autocomplete="one-time-code"]').fill(code);
  await page.getByRole('button', { name: /آگے بڑھیں|Continue/ }).click();
}

export const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
