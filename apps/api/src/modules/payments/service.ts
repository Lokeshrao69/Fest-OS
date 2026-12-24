import { can, cartTotal, formatPaise } from '@festos/shared';
import { db, withTx, type Row, type Tx } from '../../database/pool.ts';
import type { Actor } from '../../security/session.ts';
import { randomToken, sha256, shortCode } from '../../security/tokens.ts';
import { AppError, badRequest, conflict, forbidden, isPg, notFound } from '../../utilities/errors.ts';
import { activity, audit } from '../audit/service.ts';
import { notify, usersWith, vendorUsers } from '../notifications/service.ts';
import { emit, rooms } from '../../realtime/io.ts';
import { accountId, idempotent, postLedger } from '../wallet/ledger.ts';

const REQUEST_TTL_MIN = 15;
export const stallOf = (a: Actor) => { if (!a.vendorIds[0]) throw forbidden('This account is not linked to a stall'); return a.vendorIds[0]; };

// ───────── Vendor side: order + payment request ─────────
type Line = { itemId: string; quantity: number };
/** Creates the order and its payment request. Prices always come from the database; the client sends only item ids and quantities. */
async function placeOrder(tx: Tx, a: Actor, vendorId: string, items: Line[], selfService: boolean) {
  const v = await tx.one('SELECT status FROM vendors WHERE id = $1 AND festival_id = $2', [vendorId, a.festivalId]);
  if (!v) throw notFound('Stall');
  if (v.status !== 'open') throw conflict('STALL_CLOSED', selfService ? 'This stall is not taking orders right now' : v.status === 'suspended' ? 'The festival office has suspended this stall' : 'Open the stall before taking orders');
  const merged = new Map<string, number>();
  for (const i of items) merged.set(i.itemId, (merged.get(i.itemId) ?? 0) + i.quantity);
  const menu = await tx.q('SELECT id, name, price_paise FROM vendor_items WHERE vendor_id = $1 AND id = ANY($2) AND available AND NOT archived', [vendorId, [...merged.keys()]]);
  if (menu.length !== merged.size) throw conflict('ITEM_UNAVAILABLE', 'An item in this order is no longer on sale');
  if ([...merged.values()].some((q) => q > 50)) throw badRequest('At most 50 of one item per order');
  const total = cartTotal(menu.map((m) => ({ pricePaise: m.pricePaise, quantity: merged.get(m.id)! })));
  const o = (await tx.one('INSERT INTO orders (festival_id, vendor_id, created_by, total_paise, self_service) VALUES ($1,$2,$3,$4,$5) RETURNING id', [a.festivalId, vendorId, a.userId, total, selfService]))!;
  for (const m of menu) await tx.q('INSERT INTO order_items (order_id, item_id, name, unit_price_paise, quantity) VALUES ($1,$2,$3,$4,$5)', [o.id, m.id, m.name, m.pricePaise, merged.get(m.id)]);
  return (await tx.one(`INSERT INTO payment_requests (festival_id, order_id, vendor_id, code, amount_paise, expires_at) VALUES ($1,$2,$3,$4,$5, now() + make_interval(mins => $6)) RETURNING *`, [a.festivalId, o.id, vendorId, shortCode(7), total, REQUEST_TTL_MIN]))!;
}
export const createOrder = (a: Actor, items: Line[], key: string) => withTx((tx) => {
  const vendorId = stallOf(a);
  return idempotent(tx, a, 'order', key, items, async () => {
    const pr = await placeOrder(tx, a, vendorId, items, false);
    tx.afterCommit(() => emit(rooms.vendor(vendorId), 'orders'));
    return { orderId: pr.orderId as string, requestId: pr.id as string, code: pr.code as string, totalPaise: pr.amountPaise as number, expiresAt: new Date(pr.expiresAt).toISOString() };
  });
});
/** The authoritative answer to "did it go through?", used after any lost response. */
export async function orderStatus(a: Actor, id: string) {
  const o = await db.one(`SELECT o.id, o.vendor_id, o.total_paise, o.status, o.created_at, o.paid_at, r.code, r.id AS request_id, r.expires_at,
      CASE WHEN r.status IN ('awaiting','authorised') AND r.expires_at < now() THEN 'expired' ELSE r.status END AS request_status, p.id AS payment_id,
      (SELECT json_agg(json_build_object('name', i.name, 'quantity', i.quantity, 'unitPricePaise', i.unit_price_paise)) FROM order_items i WHERE i.order_id = o.id) AS items
    FROM orders o JOIN payment_requests r ON r.order_id = o.id LEFT JOIN payments p ON p.order_id = o.id WHERE o.id = $1 AND o.festival_id = $2`, [id, a.festivalId]);
  if (!o || (!can(a.role, 'money') && !a.vendorIds.includes(o.vendorId))) throw notFound('Order');
  return o;
}
export const cancelOrder = (a: Actor, id: string) => withTx(async (tx) => {
  const r = await tx.one('SELECT r.id, r.status, r.vendor_id, r.payer_id FROM payment_requests r WHERE r.order_id = $1 AND r.festival_id = $2 FOR UPDATE', [id, a.festivalId]);
  if (!r || !a.vendorIds.includes(r.vendorId)) throw notFound('Order');
  if (r.status === 'completed') throw conflict('ALREADY_PAID', 'This order is already paid. Request a refund instead.');
  await tx.q(`UPDATE payment_tokens SET status='revoked' WHERE request_id=$1 AND status='active'`, [r.id]);
  await tx.q(`UPDATE payment_requests SET status='cancelled' WHERE id=$1`, [r.id]);
  await tx.q(`UPDATE orders SET status='cancelled' WHERE id=$1`, [id]);
  tx.afterCommit(() => { emit(rooms.vendor(r.vendorId), 'orders'); if (r.payerId) emit(rooms.user(r.payerId), 'payments'); });
  return { id, status: 'cancelled' };
});

// ───────── Attendee side: review + authorise ─────────
const REQUEST = `SELECT r.id, r.code, r.amount_paise, r.payer_id, r.vendor_id, r.order_id, r.expires_at, v.name AS vendor, v.stall_code, p.id AS payment_id,
    CASE WHEN r.status IN ('awaiting','authorised') AND r.expires_at < now() THEN 'expired' ELSE r.status END AS status,
    (SELECT json_agg(json_build_object('name', i.name, 'quantity', i.quantity, 'unitPricePaise', i.unit_price_paise)) FROM order_items i WHERE i.order_id = r.order_id) AS items
  FROM payment_requests r JOIN vendors v ON v.id = r.vendor_id LEFT JOIN payments p ON p.request_id = r.id`;
export async function reviewRequest(a: Actor, code: string) {
  const r = await db.one(`${REQUEST} WHERE r.festival_id = $1 AND r.code = upper($2)`, [a.festivalId, code]);
  if (!r) throw new AppError(404, 'NOT_FOUND', 'No order with that code. Check the code on the stall screen.');
  if (r.payerId && r.payerId !== a.userId) throw conflict('CLAIMED', 'Another attendee is already paying for this order');
  return r;
}
/** Locks an order's payment request and checks that this attendee can still pay it. */
async function payable(tx: Tx, a: Actor, requestId: string) {
  const r = await tx.one('SELECT r.*, r.expires_at < now() AS lapsed, f.token_ttl_seconds FROM payment_requests r JOIN festivals f ON f.id = r.festival_id WHERE r.id = $1 AND r.festival_id = $2 FOR UPDATE OF r', [requestId, a.festivalId]);
  if (!r) throw notFound('Payment request');
  if (r.payerId && r.payerId !== a.userId) throw conflict('CLAIMED', 'Another attendee is already paying for this order');
  if (r.status === 'completed') throw conflict('ALREADY_PAID', 'This order is already paid');
  if (r.status === 'cancelled') throw conflict('REQUEST_CANCELLED', 'The stall cancelled this order');
  if (r.lapsed) throw new AppError(410, 'REQUEST_EXPIRED', 'This order expired. Ask the stall to create it again.');
  const w = await tx.one(`SELECT balance_paise FROM ledger_accounts WHERE festival_id = $1 AND user_id = $2 AND kind = 'attendee_wallet'`, [a.festivalId, a.userId]);
  if (!w) throw forbidden('This account has no wallet');
  // Early, friendly check only. The binding check happens under lock when the money moves.
  if (w.balancePaise < r.amountPaise) throw new AppError(402, 'INSUFFICIENT_FUNDS', `You need ${formatPaise(r.amountPaise - w.balancePaise)} more in your wallet`);
  return r;
}
/** Issues a single-use token bound to this order, stall, payer and amount. Any earlier token for the order stops working. */
export const authorise = (a: Actor, requestId: string) => withTx(async (tx) => {
  const r = await payable(tx, a, requestId);
  await tx.q(`UPDATE payment_tokens SET status='revoked' WHERE request_id=$1 AND status='active'`, [requestId]);
  const token = randomToken();
  const t = (await tx.one(`INSERT INTO payment_tokens (token_hash, request_id, user_id, vendor_id, amount_paise, expires_at) VALUES ($1,$2,$3,$4,$5, now() + make_interval(secs => $6)) RETURNING id, expires_at`, [sha256(token), requestId, a.userId, r.vendorId, r.amountPaise, r.tokenTtlSeconds]))!;
  await tx.q(`UPDATE payment_requests SET status='authorised', payer_id=$2 WHERE id=$1`, [requestId, a.userId]);
  tx.afterCommit(() => emit(rooms.vendor(r.vendorId), 'orders'));
  return { token, expiresAt: t.expiresAt as Date, ttlSeconds: r.tokenTtlSeconds as number, amountPaise: r.amountPaise as number };
});
export const withdraw = (a: Actor, requestId: string) => withTx(async (tx) => {
  const r = await tx.one('SELECT * FROM payment_requests WHERE id = $1 AND payer_id = $2 AND festival_id = $3 FOR UPDATE', [requestId, a.userId, a.festivalId]);
  if (!r) throw notFound('Payment request');
  if (r.status === 'completed') throw conflict('ALREADY_PAID', 'This order is already paid');
  await tx.q(`UPDATE payment_tokens SET status='revoked' WHERE request_id=$1 AND status='active'`, [requestId]);
  if (r.status === 'authorised') await tx.q(`UPDATE payment_requests SET status='awaiting', payer_id=NULL WHERE id=$1`, [requestId]);
  tx.afterCommit(() => emit(rooms.vendor(r.vendorId), 'orders'));
  return { id: requestId };
});

// ───────── Moving the money ─────────
export interface Redemption { paymentId: string; orderId: string; amountPaise: number; paidAt: string }
/** The one place a payment happens: wallet down, stall up, receipt written, order paid. The caller holds the lock on the request. */
async function settle(tx: Tx, a: Actor, r: Row, payerId: string, tokenId: string | null): Promise<Redemption> {
  const stall = (await tx.one('SELECT name FROM vendors WHERE id = $1', [r.vendorId]))!;
  const ledgerId = await postLedger(tx, { festivalId: a.festivalId, kind: 'payment', description: stall.name, createdBy: a.userId, amountPaise: r.amountPaise,
    fromAccount: await accountId(tx, a.festivalId, 'attendee_wallet', payerId), toAccount: await accountId(tx, a.festivalId, 'vendor_proceeds', r.vendorId) });
  const p = (await tx.one('INSERT INTO payments (festival_id, order_id, request_id, token_id, ledger_transaction_id, payer_id, vendor_id, amount_paise) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id, created_at', [a.festivalId, r.orderId, r.id, tokenId, ledgerId, payerId, r.vendorId, r.amountPaise]))!;
  await tx.q(`UPDATE payment_requests SET status='completed', payer_id=$2 WHERE id=$1`, [r.id, payerId]);
  await tx.q(`UPDATE orders SET status='paid', paid_at=now() WHERE id=$1`, [r.orderId]);
  await activity(tx, a.festivalId, 'payment', `${formatPaise(r.amountPaise)} paid at ${stall.name}`, 'good', r.amountPaise);
  tx.afterCommit(() => { emit([rooms.user(payerId), rooms.vendor(r.vendorId)], 'payments', { orderId: r.orderId }); emit(rooms.ops(a.festivalId), 'overview'); });
  return { paymentId: p.id, orderId: r.orderId, amountPaise: r.amountPaise, paidAt: new Date(p.createdAt).toISOString() };
}

// ───────── Scan and pay, from the attendee's phone ─────────
/** Stall QR: the attendee picks items and pays in one step. Nothing is created unless the money moves. */
export const payStall = (a: Actor, input: { vendorId: string; items: Line[]; totalPaise: number }, key: string) => withTx((tx) => idempotent(tx, a, 'pay', key, input, async () => {
  const r = await placeOrder(tx, a, input.vendorId, input.items, true);
  // They agreed to the total on their screen, so a price edited in the meantime must not be charged silently.
  if (r.amountPaise !== input.totalPaise) throw conflict('PRICE_CHANGED', `The price changed to ${formatPaise(r.amountPaise)}. You have not been charged.`);
  return { ...(await settle(tx, a, r, a.userId, null)), code: r.code as string };
}));
/** Order QR: the stall rang it up, the attendee checks it and pays. Any code issued for the same order stops working. */
export const payRequest = (a: Actor, requestId: string, key: string) => withTx((tx) => idempotent(tx, a, 'pay', key, { requestId }, async () => {
  const r = await payable(tx, a, requestId);
  await tx.q(`UPDATE payment_tokens SET status='revoked' WHERE request_id=$1 AND status='active'`, [requestId]);
  return { ...(await settle(tx, a, r, a.userId, null)), code: r.code as string };
}));
/** Paid orders the stall has not handed over yet, oldest first. */
export const waitingOrders = (a: Actor) => db.q(`SELECT o.id, o.total_paise, o.paid_at, r.code, split_part(u.full_name, ' ', 1) AS payer,
    (SELECT json_agg(json_build_object('name', i.name, 'quantity', i.quantity) ORDER BY i.name) FROM order_items i WHERE i.order_id = o.id) AS items
  FROM orders o JOIN payment_requests r ON r.order_id = o.id JOIN payments p ON p.order_id = o.id JOIN users u ON u.id = p.payer_id
  WHERE o.vendor_id = $1 AND o.self_service AND o.status = 'paid' AND o.served_at IS NULL AND p.refunded_paise < p.amount_paise ORDER BY o.paid_at, o.id LIMIT 100`, [stallOf(a)]);
export async function handOver(a: Actor, id: string) {
  const o = await db.one(`UPDATE orders SET served_at = coalesce(served_at, now()) WHERE id = $1 AND vendor_id = $2 AND self_service AND status = 'paid' RETURNING id`, [id, stallOf(a)]);
  if (!o) throw notFound('Order');
  emit(rooms.vendor(stallOf(a)), 'orders');
  return o;
}

// ───────── Redemption ─────────
/**
 * Atomic redemption. Order of work: idempotency key, lock request, lock token, validate, lock accounts, move money,
 * record payment, consume token, commit. Three layers stop a double charge: the row locks here, the UNIQUE keys on
 * payments, and the non-negative balance CHECK.
 */
export async function redeem(a: Actor, input: { token: string; orderId: string; amountPaise: number }, key: string): Promise<Redemption & { replayed: boolean }> {
  const vendorId = stallOf(a);
  const record = (outcome: string) => db.q('INSERT INTO redemption_attempts (festival_id, vendor_id, user_id, outcome, order_id, request_id) VALUES ($1,$2,$3,$4,$5,$6)', [a.festivalId, vendorId, a.userId, outcome, input.orderId, a.requestId ?? null]);
  try {
    const result = await withTx((tx) => idempotent(tx, a, 'redeem', key, { o: input.orderId, m: input.amountPaise, t: sha256(input.token).toString('hex') }, async (): Promise<Redemption> => {
      const found = await tx.one('SELECT id, request_id FROM payment_tokens WHERE token_hash = $1', [sha256(input.token)]);
      if (!found) throw new AppError(422, 'TOKEN_INVALID', 'This is not a valid payment code');
      const r = (await tx.one('SELECT * FROM payment_requests WHERE id = $1 FOR UPDATE', [found.requestId]))!;
      const t = (await tx.one('SELECT *, expires_at <= clock_timestamp() AS lapsed FROM payment_tokens WHERE id = $1 FOR UPDATE', [found.id]))!;
      if (t.vendorId !== vendorId || r.festivalId !== a.festivalId) throw new AppError(403, 'TOKEN_WRONG_VENDOR', 'This payment was authorised for a different stall');
      if (t.status === 'consumed') throw conflict('TOKEN_ALREADY_USED', 'This payment code was already used. No second charge was made.');
      if (r.status === 'cancelled') throw conflict('REQUEST_CANCELLED', 'This order was cancelled');
      if (t.status === 'revoked') throw conflict('TOKEN_REVOKED', 'The attendee replaced or withdrew this code');
      if (t.lapsed) throw new AppError(410, 'TOKEN_EXPIRED', 'This payment code expired. Ask the attendee for a new one.');
      if (r.orderId !== input.orderId || t.amountPaise !== input.amountPaise || r.amountPaise !== t.amountPaise) throw conflict('AMOUNT_MISMATCH', 'This code was authorised for a different order or amount');
      await tx.q(`UPDATE payment_tokens SET status='consumed', consumed_at=now() WHERE id=$1`, [t.id]);
      return settle(tx, a, r, t.userId, t.id);
    }));
    await record(result.replayed ? 'replayed_original' : 'success');
    return result;
  } catch (e) {
    const err = isPg(e, '23505') ? conflict('TOKEN_ALREADY_USED', 'This payment code was already used. No second charge was made.') : e;
    if (err instanceof AppError) {
      await record(err.code);
      if (['TOKEN_ALREADY_USED', 'TOKEN_INVALID', 'TOKEN_WRONG_VENDOR', 'AMOUNT_MISMATCH'].includes(err.code)) {
        await activity(db, a.festivalId, 'security', `Redemption blocked: ${err.message.split('.')[0].toLowerCase()}`, 'bad');
        emit(rooms.ops(a.festivalId), 'security');
      }
    }
    throw err;
  }
}
export async function receipt(a: Actor, id: string) {
  const p = await db.one(`SELECT p.*, v.name AS vendor, v.stall_code, u.full_name AS payer, coalesce(p.ledger_transaction_id::text, '') AS reference,
      (SELECT json_agg(json_build_object('name', i.name, 'quantity', i.quantity, 'unitPricePaise', i.unit_price_paise)) FROM order_items i WHERE i.order_id = p.order_id) AS items
    FROM payments p JOIN vendors v ON v.id = p.vendor_id JOIN users u ON u.id = p.payer_id WHERE p.id = $1 AND p.festival_id = $2`, [id, a.festivalId]);
  if (!p || !(can(a.role, 'money') || p.payerId === a.userId || a.vendorIds.includes(p.vendorId))) throw notFound('Payment');
  if (p.payerId !== a.userId && !can(a.role, 'money')) { p.payer = firstName(p.payer); delete p.payerId; }
  return p;
}
const firstName = (n: string) => n.split(' ')[0];

// ───────── Refunds ─────────
export const requestRefund = (a: Actor, input: { paymentId: string; amountPaise: number; reason: string }) => withTx(async (tx) => {
  const p = await tx.one('SELECT * FROM payments WHERE id = $1 AND festival_id = $2 FOR UPDATE', [input.paymentId, a.festivalId]);
  if (!p || !a.vendorIds.includes(p.vendorId)) throw notFound('Payment');
  if (input.amountPaise > p.amountPaise - p.refundedPaise) throw conflict('REFUND_TOO_LARGE', `At most ${formatPaise(p.amountPaise - p.refundedPaise)} can still be refunded`);
  try {
    const r = (await tx.one('INSERT INTO refunds (festival_id, payment_id, amount_paise, reason, requested_by) VALUES ($1,$2,$3,$4,$5) RETURNING id, status', [a.festivalId, p.id, input.amountPaise, input.reason, a.userId]))!;
    await notify(tx, a.festivalId, await usersWith(tx, a.festivalId, 'money'), { kind: 'refund', title: 'Refund requested', body: `${formatPaise(input.amountPaise)}: ${input.reason}`, link: '/admin/finance' });
    tx.afterCommit(() => emit([rooms.vendor(p.vendorId), rooms.ops(a.festivalId)], 'refunds'));
    return r;
  } catch (e) { if (isPg(e, '23505')) throw conflict('REFUND_PENDING', 'A refund for this payment is already waiting for review'); throw e; }
});
/** Approval posts a new compensating ledger transaction. The original payment is never edited away. */
export const decideRefund = (a: Actor, id: string, approve: boolean) => withTx(async (tx) => {
  const ref = await tx.one('SELECT payment_id FROM refunds WHERE id = $1 AND festival_id = $2', [id, a.festivalId]);
  if (!ref) throw notFound('Refund');
  const p = (await tx.one('SELECT * FROM payments WHERE id = $1 FOR UPDATE', [ref.paymentId]))!;
  const r = (await tx.one('SELECT * FROM refunds WHERE id = $1 FOR UPDATE', [id]))!;
  if (r.status !== 'requested') throw conflict('INVALID_STATE', `This refund is already ${r.status}`);
  if (approve) {
    if (p.refundedPaise + r.amountPaise > p.amountPaise) throw conflict('REFUND_TOO_LARGE', 'More than the original payment');
    const ledgerId = await postLedger(tx, { festivalId: a.festivalId, kind: 'refund', description: `Refund: ${r.reason}`, createdBy: a.userId, amountPaise: r.amountPaise,
      fromAccount: await accountId(tx, a.festivalId, 'vendor_proceeds', p.vendorId), toAccount: await accountId(tx, a.festivalId, 'attendee_wallet', p.payerId) });
    await tx.q('UPDATE payments SET refunded_paise = refunded_paise + $2 WHERE id = $1', [p.id, r.amountPaise]);
    await tx.q(`UPDATE refunds SET status='approved', decided_by=$2, decided_at=now(), ledger_transaction_id=$3 WHERE id=$1`, [id, a.userId, ledgerId]);
    await notify(tx, a.festivalId, [p.payerId], { kind: 'refund', title: 'Refund received', body: `${formatPaise(r.amountPaise)} is back in your wallet`, link: '/app/wallet' });
  } else await tx.q(`UPDATE refunds SET status='rejected', decided_by=$2, decided_at=now() WHERE id=$1`, [id, a.userId]);
  await notify(tx, a.festivalId, await vendorUsers(tx, p.vendorId), { kind: 'refund', title: approve ? 'Refund approved' : 'Refund declined', body: formatPaise(r.amountPaise), link: '/vendor/payments' });
  await audit(tx, a, approve ? 'refund.approve' : 'refund.reject', 'refund', id, { amountPaise: r.amountPaise });
  await activity(tx, a.festivalId, 'refund', `Refund of ${formatPaise(r.amountPaise)} ${approve ? 'approved' : 'declined'}`, approve ? 'info' : 'warn');
  tx.afterCommit(() => { emit([rooms.vendor(p.vendorId), rooms.ops(a.festivalId)], 'refunds'); emit(rooms.user(p.payerId), 'wallet'); emit(rooms.ops(a.festivalId), 'overview'); });
  return { id, status: approve ? 'approved' : 'rejected' };
});
export const listRefunds = (a: Actor) => db.q(`SELECT r.*, v.name AS vendor, p.amount_paise AS payment_paise, u.full_name AS requested_by_name FROM refunds r JOIN payments p ON p.id = r.payment_id JOIN vendors v ON v.id = p.vendor_id LEFT JOIN users u ON u.id = r.requested_by WHERE r.festival_id = $1 AND ($2 OR p.vendor_id = ANY($3)) ORDER BY (r.status='requested') DESC, r.created_at DESC LIMIT 200`, [a.festivalId, can(a.role, 'money'), a.vendorIds]);
