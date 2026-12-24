import { formatPaise } from '@festos/shared';
import { db, withTx } from '../../database/pool.ts';
import type { Actor } from '../../security/session.ts';
import { conflict, notFound } from '../../utilities/errors.ts';
import { activity } from '../audit/service.ts';
import { emit, rooms } from '../../realtime/io.ts';
import { accountId, postLedger } from './ledger.ts';

export async function getWallet(a: Actor) {
  const id = await accountId(db, a.festivalId, 'attendee_wallet', a.userId);
  return db.one(`SELECT a.balance_paise, u.budget_paise,
      (SELECT coalesce(sum(amount_paise - refunded_paise), 0) FROM payments WHERE payer_id = a.user_id AND festival_id = a.festival_id) AS spent_paise,
      (SELECT coalesce(json_agg(x ORDER BY x.paise DESC), '[]') FROM (SELECT v.name, sum(p.amount_paise - p.refunded_paise) AS paise FROM payments p JOIN vendors v ON v.id = p.vendor_id WHERE p.payer_id = a.user_id AND p.festival_id = a.festival_id GROUP BY v.name) x) AS by_stall
    FROM ledger_accounts a JOIN users u ON u.id = a.user_id WHERE a.id = $1`, [id]);
}
export async function walletHistory(a: Actor, p: { limit: number; offset: number }) {
  const id = await accountId(db, a.festivalId, 'attendee_wallet', a.userId);
  return db.q(`SELECT e.id, t.id AS transaction_id, t.kind, t.description, e.amount_paise, e.balance_after, t.created_at, p.id AS payment_id FROM ledger_entries e JOIN ledger_transactions t ON t.id = e.transaction_id LEFT JOIN payments p ON p.ledger_transaction_id = t.id WHERE e.account_id = $1 ORDER BY e.id DESC LIMIT $2 OFFSET $3`, [id, p.limit, p.offset]);
}
/** Step 1 of the mock checkout. Repeating the same key returns the same top-up. */
export const startTopup = (a: Actor, amountPaise: number, key: string) => withTx(async (tx) => {
  await accountId(tx, a.festivalId, 'attendee_wallet', a.userId);
  await tx.q('INSERT INTO mock_topups (festival_id, user_id, amount_paise, idempotency_key) VALUES ($1,$2,$3,$4) ON CONFLICT (user_id, idempotency_key) DO NOTHING', [a.festivalId, a.userId, amountPaise, key]);
  const t = (await tx.one('SELECT id, amount_paise, status FROM mock_topups WHERE user_id = $1 AND idempotency_key = $2', [a.userId, key]))!;
  if (t.amountPaise !== amountPaise) throw conflict('IDEMPOTENCY_MISMATCH', 'This key was already used for a different amount');
  return t as { id: string; amountPaise: number; status: string };
});
/** Step 2, standing in for a gateway callback. The row lock plus the status check make repeated callbacks harmless. */
export const settleTopup = (a: Actor, id: string, outcome: 'success' | 'failure' | 'cancel') => withTx(async (tx) => {
  const t = await tx.one('SELECT * FROM mock_topups WHERE id = $1 AND user_id = $2 AND festival_id = $3 FOR UPDATE', [id, a.userId, a.festivalId]);
  if (!t) throw notFound('Top-up');
  if (t.status !== 'pending') return { id, status: t.status as string, amountPaise: t.amountPaise as number, replayed: true };
  if (outcome !== 'success') {
    const status = outcome === 'failure' ? 'failed' : 'cancelled';
    await tx.q('UPDATE mock_topups SET status = $2, settled_at = now() WHERE id = $1', [id, status]);
    return { id, status, amountPaise: t.amountPaise as number, replayed: false };
  }
  const ledgerId = await postLedger(tx, { festivalId: a.festivalId, kind: 'topup', description: 'Demo wallet top-up', createdBy: a.userId, amountPaise: t.amountPaise,
    fromAccount: await accountId(tx, a.festivalId, 'mock_funding'), toAccount: await accountId(tx, a.festivalId, 'attendee_wallet', a.userId) });
  await tx.q(`UPDATE mock_topups SET status = 'succeeded', settled_at = now(), ledger_transaction_id = $2 WHERE id = $1`, [id, ledgerId]);
  await activity(tx, a.festivalId, 'topup', `Wallet topped up ${formatPaise(t.amountPaise)}`, 'info', t.amountPaise);
  tx.afterCommit(() => { emit(rooms.user(a.userId), 'wallet'); emit(rooms.ops(a.festivalId), 'overview'); });
  return { id, status: 'succeeded', amountPaise: t.amountPaise as number, replayed: false };
});
