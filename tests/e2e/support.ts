import { expect, type Browser, type Page } from '@playwright/test';
export const PASSWORD = 'FestOS-demo-2026';
export const email = (who: string) => `${who}@demo.festos.example`;
/** Every person gets a separate browser context, exactly as if they held their own device. */
export async function as(browser: Browser, who: string, viewport = { width: 1440, height: 900 }): Promise<Page> {
  const page = await (await browser.newContext({ viewport })).newPage();
  await page.goto('/login');
  await page.getByLabel('Email').fill(email(who)); await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).not.toHaveURL(/login/);
  return page;
}
export const PHONE = { width: 390, height: 844 };
export async function csrf(page: Page) { return (await (await page.request.get('/api/v1/auth/me')).json()).data.csrfToken as string; }
export async function balance(page: Page) { return (await (await page.request.get('/api/v1/wallet')).json()).data.balancePaise as number; }
export async function topUp(page: Page, rupees: string) {
  await page.goto('/app/wallet'); await page.getByRole('button', { name: 'Top up' }).click();
  await page.getByLabel('Amount in rupees').fill(rupees); await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Approve demo payment' }).click(); await expect(page.getByRole('dialog')).toBeHidden();
}
/** Vendor rings up items; the attendee reviews and authorises. Returns the one-time code. */
export async function sell(vendor: Page, attendee: Page, item: string) {
  await vendor.goto('/vendor'); await vendor.getByRole('button', { name: `Add ${item}` }).click(); await vendor.getByRole('button', { name: /^Charge/ }).click();
  const code = (await vendor.getByTestId('order-code').textContent())!;
  await attendee.goto('/app/pay'); await attendee.getByLabel('Order code').fill(code); await attendee.getByRole('button', { name: 'Submit' }).click();
  await attendee.getByRole('button', { name: 'Show a code for the stall to scan' }).click(); await attendee.getByText('Show the code as text').click();
  return (await attendee.getByTestId('payment-token').textContent())!;
}
export async function redeem(vendor: Page, token: string) { await vendor.getByLabel('Payment code').fill(token); await vendor.getByRole('button', { name: 'Submit' }).click(); }
