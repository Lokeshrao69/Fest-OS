import { expect, test } from '@playwright/test';
import { as, balance, csrf, PHONE, redeem, sell, topUp } from './support';
/** The six journeys the brief asks for. Each person has their own browser context. */
test.describe.configure({ mode: 'serial' });
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

test('A. a club booking is approved and appears on the calendar', async ({ browser }) => {
  const club = await as(browser, 'music.club'); const admin = await as(browser, 'admin');
  await club.goto('/club/bookings/new'); await club.getByLabel('Event name').fill('Sunrise Ragas'); await club.getByLabel('Purpose').fill('Morning raga recital for students'); await club.getByLabel('Expected headcount').fill('80');
  await club.getByLabel('Venue', { exact: true }).selectOption({ label: 'Seminar Hall, up to 200' }); await club.getByLabel('Starts').fill(`${day(5)}T08:00`); await club.getByLabel('Ends').fill(`${day(5)}T09:00`);
  await expect(club.getByText('Free at that time')).toBeVisible(); await club.getByRole('button', { name: 'Send request' }).click(); await expect(club.getByRole('heading', { name: 'Sunrise Ragas' })).toBeVisible();
  await admin.goto('/admin/bookings'); await admin.getByRole('link', { name: 'Sunrise Ragas' }).click(); await admin.getByRole('button', { name: 'Approve' }).click(); await expect(admin.getByText('Approved', { exact: true }).first()).toBeVisible();
  await expect(club.getByText('Approved', { exact: true }).first()).toBeVisible(); // pushed over the socket, no reload
  await club.goto('/club/calendar'); await club.getByLabel('Date').fill(day(5)); await expect(club.getByRole('button', { name: /Sunrise Ragas/ })).toBeVisible();
  await club.goto('/club/bookings/new'); await club.getByLabel('Venue', { exact: true }).selectOption({ label: 'Seminar Hall, up to 200' }); await club.getByLabel('Starts').fill(`${day(5)}T08:30`); await club.getByLabel('Ends').fill(`${day(5)}T09:30`);
  await expect(club.getByText('This will not work as it is')).toBeVisible(); await club.getByRole('button', { name: 'Suggest venues' }).click(); await club.getByRole('button', { name: 'Use this' }).first().click(); await expect(club.getByText('Free at that time')).toBeVisible();
});
test('B. top up, order, authorise, redeem, and refuse a replay', async ({ browser }) => {
  const aanya = await as(browser, 'aanya', PHONE); const vendor = await as(browser, 'rolls.vendor');
  await topUp(aanya, '500'); await expect(aanya.getByTestId('balance')).toHaveText('₹500');
  const token = await sell(vendor, aanya, 'Paneer Kathi Roll'); await redeem(vendor, token);
  await expect(vendor.getByText('Paid ₹120')).toBeVisible(); await expect(aanya.getByText('Paid ₹120')).toBeVisible(); expect(await balance(aanya)).toBe(38_000);
  await vendor.getByRole('button', { name: 'Next order' }).click(); await vendor.getByRole('button', { name: 'Add Paneer Kathi Roll' }).click(); await vendor.getByRole('button', { name: /^Charge/ }).click(); await redeem(vendor, token);
  await expect(vendor.getByText('Not paid')).toBeVisible(); expect(await balance(aanya)).toBe(38_000);
});
test('C. invite a guest, accept, scan the pass, see the arrival', async ({ browser }) => {
  const admin = await as(browser, 'admin'); await admin.goto('/admin/guests'); await admin.getByRole('button', { name: 'Add guest' }).click(); await admin.getByLabel('Name', { exact: true }).fill('Ingrid Vale'); await admin.getByRole('dialog').getByRole('button', { name: 'Add guest' }).click();
  const row = admin.getByRole('row', { name: /Ingrid Vale/ }); await row.getByRole('button', { name: 'Create invitation' }).click(); const link = (await admin.getByTestId('invite-link').textContent())!; await admin.keyboard.press('Escape');
  const guest = await (await browser.newContext({ viewport: PHONE })).newPage(); await guest.goto(link); await expect(guest.getByRole('heading', { name: 'Ingrid, you are invited' })).toBeVisible(); await guest.getByRole('button', { name: 'Accept invitation' }).click(); await guest.getByText('Show the code as text').click(); const pass = (await guest.getByTestId('pass-code').textContent())!;
  const guard = await as(browser, 'security', PHONE); await guard.getByLabel('Entry point').selectOption({ label: 'Main Gate' }); await guard.getByLabel('Pass code').fill(pass); await guard.getByRole('button', { name: 'Submit' }).click(); await expect(guard.getByTestId('scan-result')).toContainText('Ingrid Vale');
  await guard.getByLabel('Pass code').fill(pass); await guard.getByRole('button', { name: 'Submit' }).click(); await expect(guard.getByTestId('scan-result')).toHaveClass(/bg-bad-fill/);
  await expect(row.getByText(/Arrived/)).toBeVisible(); await admin.goto('/admin'); await expect(admin.getByText('Guests arrived')).toBeVisible();
});
test('D. two administrators approve conflicting requests: exactly one wins', async ({ browser }) => {
  const pages = await Promise.all([as(browser, 'admin'), as(browser, 'admin')]);
  await Promise.all(pages.map(async (p, i) => { await p.goto('/admin/bookings'); await p.getByRole('link', { name: ['Unplugged Finals', 'Hackathon Showcase'][i] }).click(); await expect(p.getByRole('button', { name: 'Approve' })).toBeVisible(); }));
  const codes = await Promise.all(pages.map(async (p) => { const r = p.waitForResponse((x) => x.url().endsWith('/approve')); await p.getByRole('button', { name: 'Approve' }).click(); return (await r).status(); }));
  expect(codes.sort()).toEqual([200, 409]);
  const loser = (await pages[0].getByRole('dialog').isVisible()) ? pages[0] : pages[1]; await expect(loser.getByRole('dialog')).toContainText('PostgreSQL refused this approval'); await expect(loser.getByRole('button', { name: 'Decline and suggest' }).first()).toBeVisible();
});
test('E. one payment code sent ten times at once is charged once', async ({ browser }) => {
  const aanya = await as(browser, 'aanya', PHONE); const vendor = await as(browser, 'rolls.vendor'); const before = await balance(aanya);
  const token = await sell(vendor, aanya, 'Egg Roll'); const orders = (await (await vendor.request.get('/api/v1/vendors/me/orders?limit=1')).json()).data; const t = await csrf(vendor);
  const codes = await Promise.all(Array.from({ length: 10 }, (_, i) => vendor.request.post('/api/v1/payments/redeem', { headers: { 'x-csrf-token': t, 'idempotency-key': `e2e-race-${Date.now()}-${i}` }, data: { token, orderId: orders[0].id, amountPaise: 8000 } }).then((r) => r.status())));
  expect(codes.filter((c) => c < 300)).toHaveLength(1); expect(codes.every((c) => c < 500)).toBe(true); expect(await balance(aanya)).toBe(before - 8000);
});
test('F. a lost reply is recovered without a second charge', async ({ browser }) => {
  const aanya = await as(browser, 'aanya', PHONE); const vendor = await as(browser, 'rolls.vendor'); const before = await balance(aanya); const token = await sell(vendor, aanya, 'Masala Fries');
  // The server handles the request; only its answer is dropped on the way back.
  let lost = 0; await vendor.route('**/payments/redeem', async (r) => { if (lost++) return r.continue(); await r.fetch(); await r.abort('connectionreset'); });
  await redeem(vendor, token); await expect(vendor.getByText('Payment not confirmed')).toBeVisible(); expect(await balance(aanya)).toBe(before - 7000);
  await vendor.getByRole('button', { name: 'Check payment' }).click(); await expect(vendor.getByText('Recovered from the server')).toBeVisible(); expect(await balance(aanya)).toBe(before - 7000);
  const admin = await as(browser, 'admin'); await admin.goto('/admin/finance'); await expect(admin.getByText('The books balance')).toBeVisible();
});
test('G. an organiser gives one person pit access and the same QR starts working there', async ({ browser }) => {
  const kabir = await as(browser, 'kabir', PHONE); await kabir.goto('/app/pass'); await expect(kabir.getByRole('listitem').filter({ hasText: 'Library Lawns' })).toBeVisible(); await kabir.getByText('Show the code as text').click(); const code = (await kabir.getByTestId('pass-code').textContent())!;
  const guard = await as(browser, 'security', PHONE); const scan = async () => { await guard.getByLabel('Pass code').fill(code); await guard.getByRole('button', { name: 'Submit' }).click(); };
  await guard.getByLabel('Entry point').selectOption({ label: 'Pit' }); await scan(); await expect(guard.getByTestId('scan-result')).toContainText('No access to this area');
  const admin = await as(browser, 'admin'); await admin.goto('/admin/fest'); await admin.getByLabel('Search people').fill('Kabir Malhotra'); await admin.getByRole('button', { name: 'Open Kabir Malhotra' }).click();
  await admin.getByRole('checkbox', { name: 'Pit' }).check(); await admin.getByRole('button', { name: 'Save access' }).click(); await expect(admin.getByRole('dialog')).toBeHidden();
  await expect(kabir.getByRole('listitem').filter({ hasText: 'Pit' })).toBeVisible(); // pushed, no reload
  await scan(); await expect(guard.getByTestId('scan-result')).toContainText('entry approved'); await expect(admin.getByRole('row', { name: /Kabir Malhotra/ })).toContainText('Entered Pit');
});
test('H. a wallet pays for event entry at the event counter', async ({ browser }) => {
  const aanya = await as(browser, 'aanya', PHONE); const counter = await as(browser, 'event.vendor'); await topUp(aanya, '200'); await expect.poll(() => balance(aanya)).toBeGreaterThanOrEqual(15_000); const before = await balance(aanya);
  await redeem(counter, await sell(counter, aanya, 'Rocket Cup Team Entry')); await expect(counter.getByText('Paid ₹150')).toBeVisible(); expect(await balance(aanya)).toBe(before - 15_000);
});
test('I. a club sets BST and everyone sees it at the top at once', async ({ browser }) => {
  const [aanya, guard, vendor, guest, club] = await Promise.all([as(browser, 'aanya', PHONE), as(browser, 'security', PHONE), as(browser, 'rolls.vendor'), as(browser, 'guest', PHONE), as(browser, 'music.club')]);
  for (const p of [aanya, guard, vendor, guest]) { await expect(p.getByTestId('bst')).toBeVisible(); await expect(p.getByRole('button', { name: 'Set BST' })).toHaveCount(0); }
  await club.getByRole('button', { name: 'Set BST' }).click(); await club.getByLabel('Minutes late').fill('75'); await club.getByRole('button', { name: 'Save BST' }).click();
  for (const p of [club, aanya, guard, vendor, guest]) await expect(p.getByTestId('bst')).toHaveText('BST +1 h 15 min');
});
test('J. the same QR opens the Auditorium once, until the SU allows one more entry', async ({ browser }) => {
  const aanya = await as(browser, 'aanya', PHONE); await aanya.goto('/app/pass'); await aanya.getByText('Show the code as text').click(); const code = (await aanya.getByTestId('pass-code').textContent())!;
  const guard = await as(browser, 'security', PHONE); await guard.getByLabel('Entry point').selectOption({ label: 'Auditorium' }); const result = guard.getByTestId('scan-result');
  const scan = async () => { await guard.getByLabel('Pass code').fill(code); await guard.getByRole('button', { name: 'Submit' }).click(); };
  await scan(); await expect(result).toContainText('entry approved'); await expect(aanya.getByText('Used today')).toBeVisible();
  await guard.getByRole('button', { name: 'Exit' }).click(); await scan(); await expect(result).toContainText('Exit recorded');
  await guard.getByRole('button', { name: 'Entry', exact: true }).click(); await scan(); await expect(result).toContainText('Already used here today');
  const cult = await as(browser, 'su.cultsec'); await cult.goto('/admin/fest'); await cult.getByLabel('Search people').fill('Aanya'); await cult.getByRole('button', { name: 'Open Aanya Krishnan' }).click(); await cult.getByRole('button', { name: 'Allow one more entry to Auditorium' }).click(); await expect(cult.getByRole('dialog')).toBeHidden();
  await scan(); await expect(result).toContainText('entry approved'); await expect(aanya.getByTestId('pass-code')).toHaveText(code);
});
test('K. each SU role sees only its own pages', async ({ browser }) => {
  const [president, gensec, cultsec] = await Promise.all(['su.president', 'su.gensec', 'su.cultsec'].map((x) => as(browser, x))); const link = (p: typeof president, name: string) => p.getByRole('navigation', { name: 'Main' }).getByRole('link', { name, exact: true });
  for (const p of [president, gensec, cultsec]) { await expect(link(p, 'Fest')).toBeVisible(); await expect(p.getByRole('button', { name: 'Set BST' })).toBeVisible(); await expect(link(p, 'People and roles')).toHaveCount(0); await p.goto('/admin/users'); await expect(p).toHaveURL(/\/admin$/); }
  await expect(link(president, 'Finance')).toBeVisible(); await expect(link(president, 'Guests')).toBeVisible(); await expect(link(gensec, 'Finance')).toBeVisible(); await expect(link(gensec, 'Guests')).toHaveCount(0); await expect(link(cultsec, 'Guests')).toBeVisible(); await expect(link(cultsec, 'Finance')).toHaveCount(0); await expect(cultsec.getByText('Stall sales')).toHaveCount(0);
  await cultsec.goto('/admin/calendar'); await cultsec.getByRole('button', { name: /Paper Lanterns/ }).first().click(); await expect(cultsec).toHaveURL(/\/admin\/bookings\/[\w-]{36}$/);
});
test('L. scan the stall QR, pay in one tap, and the order shows on the stall screen', async ({ browser }) => {
  const aanya = await as(browser, 'aanya', PHONE); const vendor = await as(browser, 'rolls.vendor'); await topUp(aanya, '500'); const before = await balance(aanya);
  const id = (await (await vendor.request.get('/api/v1/vendors/me')).json()).data.id as string; await vendor.goto('/vendor/stall'); await expect(vendor.getByRole('img', { name: 'Stall QR code' })).toBeVisible(); await vendor.goto('/vendor');
  await aanya.goto('/app/pay'); await aanya.getByLabel('Order code').fill(`http://fest.example/app/stall/${id}`); await aanya.getByRole('button', { name: 'Submit' }).click();
  await aanya.getByRole('button', { name: 'Add Paneer Kathi Roll' }).click(); await aanya.getByRole('button', { name: 'Add Paneer Kathi Roll' }).click();
  // The server takes the payment, but its answer is lost on the way back.
  let lost = 0; await aanya.route('**/payments/stall', async (r) => { if (lost++) return r.continue(); await r.fetch(); await r.abort('connectionreset'); });
  await aanya.getByRole('button', { name: 'Pay ₹240' }).click(); await aanya.getByRole('button', { name: 'Check payment' }).click(); await expect(aanya.getByRole('heading', { name: 'Paid ₹240' })).toBeVisible(); expect(await balance(aanya)).toBe(before - 24_000);
  const code = (await aanya.getByTestId('order-number').textContent())!; const card = vendor.getByRole('region', { name: 'Paid orders' }).getByRole('listitem').filter({ hasText: code }).first(); await expect(card).toContainText('Aanya'); await expect(card).toContainText('2 xPaneer Kathi Roll'); // pushed, no reload
  await vendor.getByRole('button', { name: `Handed over ${code}` }).click(); await expect(vendor.getByText(code)).toHaveCount(0);
});
test('M. an order the stall rings up is paid from the phone with no second scan', async ({ browser }) => {
  const aanya = await as(browser, 'aanya', PHONE); const vendor = await as(browser, 'rolls.vendor'); const before = await balance(aanya);
  await vendor.getByRole('button', { name: 'Add Egg Roll' }).click(); await vendor.getByRole('button', { name: /^Charge/ }).click(); const code = (await vendor.getByTestId('order-code').textContent())!;
  await aanya.goto(`/app/pay/${code}`); await aanya.getByRole('button', { name: 'Pay ₹80' }).click(); await expect(aanya.getByText('Paid ₹80')).toBeVisible(); await expect(vendor.getByText('Paid ₹80')).toBeVisible(); await expect(vendor.getByText('Confirmed by the server.')).toBeVisible(); expect(await balance(aanya)).toBe(before - 8000);
});
