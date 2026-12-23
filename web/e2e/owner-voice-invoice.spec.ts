import { expect, test } from '@playwright/test';
import { login, shot } from './helpers';

// Assignment requirement: login, mock voice command, confirmation and invoice creation (end to end),
// plus the customer seeing the new bill in the portal. Each run uses fresh phone numbers (new tenant).
const rnd = () => String(Math.floor(1_000_000 + Math.random() * 8_999_999));
const ownerPhone = `0300${rnd()}`;
const customerPhone = `0321${rnd()}`;

test('owner: login → onboarding → mock voice command → confirm → invoice; customer sees it live', async ({ browser }) => {
  const ownerCtx = await browser.newContext();
  const page = await ownerCtx.newPage();

  await page.goto('/');
  await shot(page, '01_landing');
  await login(page, 'owner', ownerPhone);

  // Onboarding: language in native script, then the shop name (typed fallback in mock mode).
  await expect(page).toHaveURL(/onboarding/);
  await shot(page, '02_onboarding_language');
  await page.getByRole('button', { name: /اردو/ }).click();
  await expect(page.getByRole('heading', { name: 'اپنی دکان کا نام بولیں' })).toBeVisible();
  await page.getByRole('button', { name: /بولنے کے لیے دبائیں|بولیں/ }).click();          // mic is unavailable in headless → typed testing fallback
  const nameBox = page.locator('main input');
  await nameBox.waitFor();
  await nameBox.fill('احمد جنرل سٹور');
  await page.getByRole('button', { name: /Send|بھیجیں/ }).click();
  await shot(page, '03_onboarding_name_confirm');
  await page.getByRole('button', { name: 'ٹھیک ہے' }).click();

  // Dashboard
  await expect(page).toHaveURL(/\/owner$/);
  await expect(page.getByRole('heading', { name: 'احمد جنرل سٹور' })).toBeVisible();
  await shot(page, '04_owner_dashboard_empty');

  // Mock voice command (text injection) with a phone number so the customer can log in later.
  await page.getByText(/ٹائپ کریں \(ٹیسٹنگ\)|Test input \(mock\)|Type \(testing\)/).click();
  await page.getByTestId('command-text').fill(`New customer Bilal ${customerPhone}`);
  await page.getByTestId('command-text').press('Enter');
  await expect(page.getByRole('button', { name: 'ٹھیک ہے' })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'ٹھیک ہے' }).click();
  await expect(page.getByText('ہو گیا').first()).toBeVisible({ timeout: 20_000 });

  // The customer opens the portal before the bill is created, to receive it in real time.
  const custCtx = await browser.newContext();
  const cpage = await custCtx.newPage();
  await login(cpage, 'customer', customerPhone);
  await expect(cpage).toHaveURL(/portal/);

  await page.getByTestId('command-text').fill('Bilal bought 3 kg rice for 900 and he paid 400');
  await page.getByTestId('command-text').press('Enter');
  const confirm = page.getByRole('button', { name: 'ٹھیک ہے' });
  await expect(confirm).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('نیا بل').first()).toBeVisible();
  await shot(page, '05_confirmation_card');

  // Nothing is created before confirmation.
  const before = await page.request.get('http://localhost:4000/api/v1/invoices', { headers: await authHeader(page) });
  expect((await before.json()).items).toHaveLength(0);

  await confirm.click();
  await expect(page.getByText('ہو گیا').first()).toBeVisible({ timeout: 20_000 });
  await shot(page, '06_command_executed_dashboard');

  // Invoice exists with the right numbers and status.
  await page.getByRole('link', { name: 'بل' }).first().click();
  const list = page.getByTestId('invoice-list');
  await expect(list).toContainText('INV-000001');
  await expect(list).toContainText('Bilal');
  await expect(list).toContainText('Rs 900');
  await expect(list).toContainText('کچھ ادا');                    // partly paid
  await shot(page, '07_invoices_list');

  // Customer directory shows Bilal and his pending due.
  await page.getByRole('link', { name: 'گاہک' }).first().click();
  await expect(page.getByTestId('customers-list')).toContainText('Bilal');

  // Customer portal: live notification and the bill with real invoice number.
  await expect(cpage.getByTestId('live-toast')).toBeVisible({ timeout: 20_000 });
  await shot(cpage, '08_customer_live_notification');
  await expect(cpage.getByTestId('portal-invoices')).toContainText('INV-000001');
  await expect(cpage.getByTestId('portal-invoices')).toContainText('Rs 900');
  await shot(cpage, '09_customer_portal_invoices');

  await page.getByRole('link', { name: 'رپورٹ' }).first().click();
  await expect(page.getByText('Rs 900').first()).toBeVisible();
  await shot(page, '10_reports');
  await page.getByRole('link', { name: 'سامان' }).first().click();
  await shot(page, '11_stock');

  // Phone layout (responsive): bottom tab bar instead of the side rail.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/owner');
  await expect(page.getByRole('heading', { name: 'احمد جنرل سٹور' })).toBeVisible();
  await shot(page, '12_owner_dashboard_mobile');
  await ownerCtx.close(); await custCtx.close();
});

async function authHeader(page: import('@playwright/test').Page) {
  const s = await page.evaluate(() => JSON.parse(localStorage.getItem('awaaz.session') ?? '{}'));
  return { Authorization: `Bearer ${s.accessToken}` };
}
