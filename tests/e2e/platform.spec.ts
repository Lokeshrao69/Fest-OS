import { expect, test } from '@playwright/test';
import { as, PHONE } from './support';
test('offline: schedule and saved plan open, personal data stays out of the cache', async ({ browser }) => {
  const context = await browser.newContext({ viewport: PHONE, serviceWorkers: 'allow' }); const page = await context.newPage();
  await page.goto('/login'); await page.getByRole('button', { name: /Kabir Malhotra/ }).click(); await expect(page.getByRole('heading', { name: 'Hi Kabir' })).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready); await page.goto('/app/plan'); await expect(page.getByText('Rocket Cup: Finals').first()).toBeVisible(); await page.goto('/app/map'); await expect(page.getByRole('group', { name: 'Campus map' })).toBeVisible(); await page.goto('/app/wallet'); await expect(page.getByTestId('balance')).toBeVisible(); await page.goto('/schedule'); await expect(page.getByRole('heading', { level: 3 }).first()).toBeVisible(); await page.waitForLoadState('networkidle');
  const cached = await page.evaluate(async () => { const out: string[] = []; for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) out.push(new URL(r.url).pathname); return out; });
  expect(cached.filter((u) => u.startsWith('/api/') && !u.startsWith('/api/v1/public/'))).toEqual([]);
  await context.setOffline(true); await page.goto('/app/plan'); await expect(page.getByText(/Saved copy from/)).toBeVisible(); await expect(page.getByText('You are offline.', { exact: false })).toBeVisible();
  await page.goto('/app/map'); await expect(page.getByRole('group', { name: 'Campus map' })).toBeVisible(); await page.goto('/app/wallet'); await expect(page.getByText('No connection to FestOS').first()).toBeVisible();
  await context.setOffline(false); await page.goto('/app/profile'); await page.getByRole('button', { name: 'Sign out' }).click(); await expect(page).toHaveURL(/login/);
  expect(await page.evaluate(() => new Promise((ok) => { const r = indexedDB.open('festos'); r.onsuccess = () => { const q = r.result.transaction('kv').objectStore('kv').count(); q.onsuccess = () => ok(q.result); }; }))).toBe(0);
});
test('roles cannot open each other\'s workspaces', async ({ browser }) => {
  const page = await as(browser, 'dosa.vendor'); await page.goto('/admin/finance'); await expect(page).toHaveURL(/\/vendor$/);
  expect((await page.request.get('/api/v1/admin/reconciliation')).status()).toBe(403);
});
test('the attack lab holds and simulations are labelled', async ({ browser }) => {
  const page = await as(browser, 'admin'); await page.goto('/admin/security'); await page.getByRole('tab', { name: 'Attack lab' }).click(); await page.getByRole('button', { name: 'Run against the live API' }).click(); await expect(page.getByText('Held. The system behaved correctly.')).toBeVisible({ timeout: 30_000 });
  await page.goto('/admin/festpulse'); await page.getByRole('button', { name: 'Start' }).click(); await page.getByRole('button', { name: 'Watch in the command centre' }).click(); await expect(page.getByText('SIMULATION MODE')).toBeVisible(); await expect(page.getByText('On campus now')).toBeVisible();
  await page.getByRole('button', { name: /Return to/ }).click(); await page.getByRole('button', { name: 'Stop' }).click(); await page.getByRole('button', { name: 'Reset' }).click(); await page.getByRole('button', { name: 'Delete simulation' }).click(); await expect(page.getByText('No simulation yet')).toBeVisible();
});
test('keyboard: skip link, visible focus and dialog focus trap', async ({ browser }) => {
  const page = await as(browser, 'kabir'); await page.goto('/app/wallet'); await expect(page.getByTestId('balance')).toBeVisible(); await page.keyboard.press('Tab'); await expect(page.getByText('Skip to content')).toBeFocused();
  await page.getByRole('button', { name: 'Top up' }).focus(); await page.keyboard.press('Enter'); await expect(page.getByRole('dialog')).toBeVisible(); for (let i = 0; i < 12; i++) await page.keyboard.press('Tab'); expect(await page.evaluate(() => !!document.activeElement?.closest('[role=dialog]'))).toBe(true); await page.keyboard.press('Escape'); await expect(page.getByRole('button', { name: 'Top up' })).toBeFocused();
});
