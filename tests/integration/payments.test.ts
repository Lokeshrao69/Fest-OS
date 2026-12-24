import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { api, closeAll, db, expectReconciled, fund, key, listen, makeOrder, person, proceedsOf, tally, walletOf, world, type Api } from './helpers.ts';
import type { World } from '../../apps/api/src/modules/simulation/world.ts';
import type { Actor } from '../../apps/api/src/security/session.ts';

let w: World; let payer: Actor; let me: Api;
beforeAll(listen); afterAll(closeAll);
beforeEach(async () => { w = await world(); payer = await person(w); me = await api(payer); });
const vendorId = (i = 1) => w.stalls[i].actor.vendorIds[0];

describe('top-ups', () => {
  it('credits once for a repeated request and repeated confirmations', async () => {
    const k = key(); const starts = await Promise.all(Array.from({ length: 5 }, () => me.post('/wallet/topups', { amountPaise: 50_000 }, { 'idempotency-key': k })));
    const ids = new Set(starts.map((r) => r.body.data.id)); expect(ids.size).toBe(1);
    await Promise.all(Array.from({ length: 8 }, () => me.post(`/wallet/topups/${[...ids][0]}/confirm`, { outcome: 'success' }).expect(200)));
    expect(await walletOf(payer)).toBe(50_000); await expectReconciled(w);
  });
  it('moves no money on failure or cancellation, even if success arrives later', async () => {
    for (const outcome of ['failure', 'cancel']) {
      const { id } = (await me.post('/wallet/topups', { amountPaise: 10_000 }).expect(201)).body.data;
      await me.post(`/wallet/topups/${id}/confirm`, { outcome }).expect(200); await me.post(`/wallet/topups/${id}/confirm`, { outcome: 'success' }).expect(200);
    }
    expect(await walletOf(payer)).toBe(0);
  });
  it('validates amounts and ownership', async () => {
    for (const amountPaise of [0, -500, 10.5, 1_000_001]) await me.post('/wallet/topups', { amountPaise }).expect(400);
    const { id } = (await me.post('/wallet/topups', { amountPaise: 10_000 })).body.data; const other = await api(await person(w)); await other.post(`/wallet/topups/${id}/confirm`, { outcome: 'success' }).expect(404);
  });
});
describe('QR payment', () => {
  it('moves the exact amount from wallet to stall', async () => {
    await fund(payer, 50_000); const { vendor, order, body } = await makeOrder(w, me);
    expect(body.amountPaise).toBe(12_000);
    const r = await vendor.post('/payments/redeem', body).expect(200);
    expect([await walletOf(payer), await proceedsOf(vendorId())]).toEqual([38_000, 12_000]);
    expect((await vendor.get(`/vendor/orders/${order.orderId}`)).body.data).toMatchObject({ status: 'paid', paymentId: r.body.data.paymentId });
    expect((await me.get('/wallet/transactions')).body.data[0]).toMatchObject({ amountPaise: -12_000, balanceAfter: 38_000 });
    await expectReconciled(w);
  });
  it('stores only a hash of the token', async () => {
    await fund(payer, 50_000); const { body } = await makeOrder(w, me);
    expect((await db.one(`SELECT count(*) AS n FROM payment_tokens t WHERE t::text LIKE '%' || $1 || '%'`, [body.token]))!.n).toBe(0);
  });
  it.each([2, 10])('%i simultaneous redemptions charge once', async (n) => {
    await fund(payer, 50_000); const { vendor, body } = await makeOrder(w, me);
    const rs = await Promise.all(Array.from({ length: n }, () => vendor.post('/payments/redeem', body)));
    expect(tally(rs)).toEqual({ 200: 1, TOKEN_ALREADY_USED: n - 1 });
    expect([await walletOf(payer), await proceedsOf(vendorId())]).toEqual([38_000, 12_000]); await expectReconciled(w);
  });
  it('several tokens cannot overspend one wallet', async () => {
    await fund(payer, 30_000); const orders = []; for (let i = 0; i < 6; i++) orders.push(await makeOrder(w, me, i % 2 ? 1 : 1));
    const rs = await Promise.all(orders.map((o) => o.vendor.post('/payments/redeem', o.body)));
    expect(tally(rs)).toEqual({ 200: 2, INSUFFICIENT_FUNDS: 4 }); expect(await walletOf(payer)).toBe(6_000); await expectReconciled(w);
  });
  it('recovers a lost response with the same key and never charges again', async () => {
    await fund(payer, 50_000); const { vendor, body, order } = await makeOrder(w, me); const k = { 'idempotency-key': key() };
    const first = (await vendor.post('/payments/redeem', body, k).expect(200)).body.data; const again = (await vendor.post('/payments/redeem', body, k).expect(200)).body.data;
    expect(again).toMatchObject({ paymentId: first.paymentId, replayed: true }); expect(await walletOf(payer)).toBe(38_000);
    expect((await vendor.get(`/vendor/orders/${order.orderId}`)).body.data.paymentId).toBe(first.paymentId);
    expect((await vendor.post('/payments/redeem', { ...body, amountPaise: 1 }, k).expect(422)).body.error.code).toBe('IDEMPOTENCY_MISMATCH');
  });
  it('concurrent retries with one key all get the original receipt', async () => {
    await fund(payer, 50_000); const { vendor, body } = await makeOrder(w, me); const k = { 'idempotency-key': key() };
    const rs = await Promise.all(Array.from({ length: 6 }, () => vendor.post('/payments/redeem', body, k)));
    expect(new Set(rs.map((r) => r.body.data?.paymentId)).size).toBe(1); expect(await walletOf(payer)).toBe(38_000);
  });
  it('rejects forged, expired, replaced, cross-stall and altered tokens', async () => {
    await fund(payer, 100_000); const a = await makeOrder(w, me); const thief = await api(w.stalls[0].actor);
    const code = async (c: Api, body: object, status: number) => (await c.post('/payments/redeem', body).expect(status)).body.error.code;
    expect(await code(a.vendor, { ...a.body, token: 'A'.repeat(43) }, 422)).toBe('TOKEN_INVALID');
    expect(await code(thief, a.body, 403)).toBe('TOKEN_WRONG_VENDOR');
    expect(await code(a.vendor, { ...a.body, amountPaise: 90_000 }, 409)).toBe('AMOUNT_MISMATCH');
    const b = await makeOrder(w, me); expect(await code(a.vendor, { ...a.body, token: b.body.token }, 409)).toBe('AMOUNT_MISMATCH');
    const t2 = (await me.post(`/payment-requests/${a.order.requestId}/authorise`).expect(200)).body.data.token; expect(await code(a.vendor, a.body, 409)).toBe('TOKEN_REVOKED');
    await db.q(`UPDATE payment_tokens SET expires_at = now() - interval '1 second' WHERE request_id=$1 AND status='active'`, [a.order.requestId]); expect(await code(a.vendor, { ...a.body, token: t2 }, 410)).toBe('TOKEN_EXPIRED');
    await b.vendor.post(`/vendor/orders/${b.order.orderId}/cancel`).expect(200); expect(await code(b.vendor, b.body, 409)).toBe('REQUEST_CANCELLED');
    expect(await walletOf(payer)).toBe(100_000); expect((await db.one(`SELECT count(*) AS n FROM redemption_attempts WHERE festival_id=$1`, [w.festivalId]))!.n).toBe(7);
  });
  it('prices orders from the database and isolates stalls from each other', async () => {
    const v = await api(w.stalls[1].actor); await v.post('/vendor/orders', { items: [{ itemId: w.stalls[0].items[0].id, quantity: 1 }] }).expect(409);
    await fund(payer, 50_000); const { vendor, body, order } = await makeOrder(w, me); const p = (await vendor.post('/payments/redeem', body)).body.data.paymentId; const other = await api(w.stalls[0].actor);
    await other.get(`/vendor/orders/${order.orderId}`).expect(404); await other.get(`/payments/${p}`).expect(404); await other.post('/refunds', { paymentId: p, amountPaise: 100, reason: 'mine now' }).expect(404);
    await (await api(await person(w))).get(`/payments/${p}`).expect(404); await me.get(`/payments/${p}`).expect(200);
  });
  it('stops a second attendee from taking over an order', async () => {
    await fund(payer, 50_000); const { order } = await makeOrder(w, me); const p2 = await person(w); await fund(p2, 50_000);
    expect((await (await api(p2)).post(`/payment-requests/${order.requestId}/authorise`).expect(409)).body.error.code).toBe('CLAIMED');
  });
});
describe('scan and pay', () => {
  const basket = (stall = 1, quantity = 1) => ({ vendorId: vendorId(stall), items: [{ itemId: w.stalls[stall].items[0].id, quantity }], totalPaise: w.stalls[stall].items[0].pricePaise * quantity });
  it('pays a stall in one step and shows the order there until it is handed over', async () => {
    await fund(payer, 50_000); const vendor = await api(w.stalls[1].actor); const rival = await api(w.stalls[0].actor);
    const p = (await me.post('/payments/stall', basket(1, 2)).expect(201)).body.data; expect([await walletOf(payer), await proceedsOf(vendorId())]).toEqual([26_000, 24_000]);
    const [o, ...rest] = (await vendor.get('/vendor/orders/waiting').expect(200)).body.data; expect(rest).toEqual([]); expect(o).toMatchObject({ id: p.orderId, code: p.code, totalPaise: 24_000, payer: 'Test', items: [{ name: w.stalls[1].items[0].name, quantity: 2 }] });
    expect((await rival.get('/vendor/orders/waiting')).body.data).toEqual([]); await rival.post(`/vendor/orders/${p.orderId}/hand-over`).expect(404); await me.get('/vendor/orders/waiting').expect(403);
    await vendor.post(`/vendor/orders/${p.orderId}/hand-over`).expect(200); expect((await vendor.get('/vendor/orders/waiting')).body.data).toEqual([]); await expectReconciled(w);
  });
  it('charges once however often the button is pressed, and a fresh basket is a fresh order', async () => {
    await fund(payer, 50_000); const k = { 'idempotency-key': key() }; const rs = await Promise.all(Array.from({ length: 8 }, () => me.post('/payments/stall', basket(), k)));
    expect(new Set(rs.map((r) => r.body.data?.paymentId)).size).toBe(1); expect(await walletOf(payer)).toBe(38_000); await me.post('/payments/stall', basket()).expect(201); expect(await walletOf(payer)).toBe(26_000); await expectReconciled(w);
  });
  it('cannot overspend, and a refused payment leaves no order behind', async () => {
    await fund(payer, 30_000); const rs = await Promise.all(Array.from({ length: 6 }, () => me.post('/payments/stall', basket()))); expect(tally(rs)).toEqual({ 201: 2, INSUFFICIENT_FUNDS: 4 }); expect(await walletOf(payer)).toBe(6_000);
    expect((await db.one('SELECT count(*) AS n FROM orders WHERE festival_id=$1', [w.festivalId]))!.n).toBe(2); await expectReconciled(w);
  });
  it('refuses a changed price, a closed stall, foreign items and other festivals', async () => {
    await fund(payer, 50_000); const code = async (body: object, status: number) => (await me.post('/payments/stall', body).expect(status)).body.error.code; const b = basket();
    await db.q('UPDATE vendor_items SET price_paise = price_paise + 500 WHERE id=$1', [b.items[0].itemId]); expect(await code(b, 409)).toBe('PRICE_CHANGED');
    expect(await code({ ...b, vendorId: vendorId(0) }, 409)).toBe('ITEM_UNAVAILABLE'); const other = await world(); expect(await code({ ...b, vendorId: other.stalls[1].actor.vendorIds[0] }, 404)).toBe('NOT_FOUND');
    await db.q(`UPDATE vendors SET status='closed' WHERE id=$1`, [vendorId()]); expect(await code(b, 409)).toBe('STALL_CLOSED'); await (await api(w.stalls[0].actor)).post('/payments/stall', b).expect(403); expect(await walletOf(payer)).toBe(50_000);
  });
  it('pays an order the stall rang up, and only once even if its code is scanned at the same moment', async () => {
    await fund(payer, 50_000); const { vendor, order, body } = await makeOrder(w, me); const p2 = await person(w); await fund(p2, 50_000); await (await api(p2)).post(`/payment-requests/${order.requestId}/pay`).expect(409);
    const rs = await Promise.all([vendor.post('/payments/redeem', body), ...Array.from({ length: 5 }, () => me.post(`/payment-requests/${order.requestId}/pay`))]); expect(rs.filter((r) => r.status === 200)).toHaveLength(1); expect(rs.every((r) => r.status < 500)).toBe(true);
    expect([await walletOf(payer), await proceedsOf(vendorId())]).toEqual([38_000, 12_000]); expect((await vendor.get(`/vendor/orders/${order.orderId}`)).body.data.status).toBe('paid'); expect((await vendor.get('/vendor/orders/waiting')).body.data).toEqual([]); await expectReconciled(w);
  });
});
describe('refunds', () => {
  it('compensates with a new transaction and cannot exceed the payment', async () => {
    await fund(payer, 50_000); const { vendor, body } = await makeOrder(w, me); const paymentId = (await vendor.post('/payments/redeem', body)).body.data.paymentId; const admin = await api(w.operator);
    await vendor.post('/refunds', { paymentId, amountPaise: 12_001, reason: 'too much' }).expect(409);
    const id = (await vendor.post('/refunds', { paymentId, amountPaise: 5_000, reason: 'Half order' }).expect(201)).body.data.id; await vendor.post(`/refunds/${id}/approve`).expect(403);
    expect(tally(await Promise.all([1, 2, 3].map(() => admin.post(`/refunds/${id}/approve`))))).toEqual({ 200: 1, INVALID_STATE: 2 });
    expect([await walletOf(payer), await proceedsOf(vendorId())]).toEqual([43_000, 7_000]);
    await vendor.post('/refunds', { paymentId, amountPaise: 7_001, reason: 'again' }).expect(409);
    expect((await db.one(`SELECT count(*) AS n FROM ledger_transactions WHERE festival_id=$1`, [w.festivalId]))!.n).toBe(3); await expectReconciled(w);
  });
});
describe('ledger safety nets', () => {
  it('rejects an unbalanced transaction at commit', async () => {
    const acct = (await db.one(`SELECT id FROM ledger_accounts WHERE user_id=$1`, [payer.userId]))!.id; const { withTx } = await import('./helpers.ts');
    await expect(withTx(async (tx) => { const t = (await tx.one(`INSERT INTO ledger_transactions (festival_id, kind, description) VALUES ($1,'topup','bad') RETURNING id`, [w.festivalId]))!; await tx.q('INSERT INTO ledger_entries (festival_id, transaction_id, account_id, amount_paise, balance_after) VALUES ($1,$2,$3,100,0)', [w.festivalId, t.id, acct]); })).rejects.toThrow(/unbalanced/);
    expect(await walletOf(payer)).toBe(0);
  });
  it('survives a mixed storm of payments, top-ups and refunds', async () => {
    const admin = await api(w.operator); const people = await Promise.all(Array.from({ length: 8 }, async () => { const p = await person(w); await fund(p, 60_000); return api(p); }));
    await Promise.all(people.map(async (p, i) => { for (let n = 0; n < 4; n++) { const o = await makeOrder(w, p, (i + n) % 2); const r = await Promise.all([o.vendor.post('/payments/redeem', o.body), o.vendor.post('/payments/redeem', o.body)]); expect(r.filter((x) => x.status === 200)).toHaveLength(1);
      if (n === 1) { const paymentId = r.find((x) => x.status === 200)!.body.data.paymentId; const id = (await o.vendor.post('/refunds', { paymentId, amountPaise: 1_000, reason: 'storm' })).body.data.id; await admin.post(`/refunds/${id}/approve`).expect(200); } } }));
    expect((await db.one('SELECT count(*) AS n FROM payments WHERE festival_id=$1', [w.festivalId]))!.n).toBe(32); await expectReconciled(w);
  });
});
