import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { as } from './support';
/** Opens every screen at phone, tablet and desktop width and fails on sideways scrolling, console errors, failed requests or WCAG 2.1 AA violations that axe can detect, in both themes. */
const ROUTES: Record<string, string[]> = {
  '': ['/', '/login', '/register', '/schedule', '/nowhere'],
  kabir: ['/app', '/app/events', '/app/plan', '/app/wallet', '/app/pay', '/app/stall/S2', '/app/pass', '/app/map', '/app/notifications', '/app/profile', '/app/report'],
  'music.club': ['/club', '/club/calendar', '/club/bookings', '/club/bookings/new', '/club/events', '/club/guests', '/club/map', '/club/pass', '/club/notifications'],
  'rolls.vendor': ['/vendor', '/vendor/payments', '/vendor/sales', '/vendor/menu', '/vendor/stall', '/vendor/pass'],
  security: ['/security', '/security/recent', '/security/occupancy', '/security/incidents', '/security/pass'],
  guest: ['/guest'],
  'su.president': ['/admin', '/admin/fest', '/admin/pass', '/admin/bookings', '/admin/incidents', '/admin/finance', '/admin/guests'],
  'su.gensec': ['/admin', '/admin/fest', '/admin/pass', '/admin/bookings', '/admin/incidents', '/admin/venues', '/admin/vendors'],
  'su.cultsec': ['/admin', '/admin/fest', '/admin/pass', '/admin/bookings', '/admin/incidents', '/admin/calendar', '/admin/guests'],
  admin: ['/admin', '/admin/bookings', '/admin/calendar', '/admin/venues', '/admin/map', '/admin/guests', '/admin/fest', '/admin/scanner', '/admin/finance', '/admin/finance?tab=ledger', '/admin/finance?tab=refunds', '/admin/vendors', '/admin/users', '/admin/incidents', '/admin/announcements', '/admin/security', '/admin/audit', '/admin/festpulse', '/admin/demo', '/admin/settings', '/admin/notifications'],
};
test.describe.configure({ mode: 'parallel' });
const GROUPS = Object.entries(ROUTES).flatMap(([who, paths]) => Array.from({ length: Math.ceil(paths.length / 7) }, (_, i) => [who, paths.slice(i * 7, i * 7 + 7), i + 1] as const));
for (const [who, paths, part] of GROUPS) test(`screens fit and stay quiet: ${who || 'public'} ${part}`, async ({ browser }) => {
  test.setTimeout(180_000);
  const page = who ? await as(browser, who) : await (await browser.newContext()).newPage(); const problems: string[] = [];
  page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !m.text().includes('blocked by Playwright')) problems.push(`${page.url()} console: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`${page.url()} error: ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 400) problems.push(`${page.url()} ${r.status()} ${r.url()}`); });
  for (const path of paths) { await page.goto(path); await expect(page.locator('h1')).toHaveCount(1); await expect(page.locator('[role=status][aria-label=Loading]')).toHaveCount(0); await page.waitForLoadState('networkidle').catch(() => {}); for (const [w, h] of [[390, 844], [768, 1024], [1440, 900]]) {
    await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(120);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); if (over > 0) problems.push(`${path} at ${w}px overflows by ${over}px`);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${(who + path).replace(/[^a-z0-9]+/gi, '-')}-${w}.png`, fullPage: true });
  } for (const theme of ['light', 'dark']) { await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme); await page.waitForTimeout(250); const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze(); for (const v of violations) problems.push(`${path} ${theme} ${v.id}: ${v.nodes.slice(0, 3).map((n) => `${n.target.join(' ')} ${n.any[0]?.message ?? ''}`).join(' | ')}`); }
  }
  expect(problems).toEqual([]);
});
