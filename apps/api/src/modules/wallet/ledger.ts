import type { Db, Tx } from '../../database/pool.ts';
import { sha256 } from '../../security/tokens.ts';
import type { Actor } from '../../security/session.ts';
import { AppError } from '../../utilities/errors.ts';

/**
 * Lock order used by every money path, so two paths can never wait on each other in a cycle:
 *   idempotency key -> business row (top-up | payment request -> token | payment -> refund) -> ledger accounts by id.
 */
export async function postLedger(tx: Tx, p: { festivalId: string; kind: 'topup' | 'payment' | 'refund'; description: string; createdBy: string | null; fromAccount: string; toAccount: string; amountPaise: number }): Promise<string> {
  if (!Number.isSafeInteger(p.amountPaise) || p.amountPaise <= 0) throw new Error('ledger amount must be a positive integer');
  const accounts = await tx.q('SELECT id, kind, balance_paise FROM ledger_accounts WHERE id = ANY($1) AND festival_id = $2 ORDER BY id FOR UPDATE', [[p.fromAccount, p.toAccount], p.festivalId]);
  if (accounts.length !== 2) throw new Error('ledger accounts missing or in another festival');
  const from = accounts.find((x) => x.id === p.fromAccount)!;
  if (from.kind !== 'mock_funding' && from.balancePaise < p.amountPaise)
    throw new AppError(402, 'INSUFFICIENT_FUNDS', from.kind === 'attendee_wallet' ? 'The wallet balance is too low for this payment' : 'Stall proceeds are too low for this refund');
  const t = (await tx.one('INSERT INTO ledger_transactions (festival_id, kind, description, created_by) VALUES ($1,$2,$3,$4) RETURNING id', [p.festivalId, p.kind, p.description, p.createdBy]))!;
  await tx.q('INSERT INTO ledger_entries (festival_id, transaction_id, account_id, amount_paise, balance_after) VALUES ($1,$2,$3,$4,0), ($1,$2,$5,$6,0)', [p.festivalId, t.id, p.fromAccount, -p.amountPaise, p.toAccount, p.amountPaise]);
  return t.id;
}
export async function accountId(d: Db, festivalId: string, kind: 'attendee_wallet' | 'vendor_proceeds' | 'mock_funding', owner?: string): Promise<string> {
  const r = await d.one(`SELECT id FROM ledger_accounts WHERE festival_id = $1 AND kind = $2 AND ($3::uuid IS NULL OR user_id = $3 OR vendor_id = $3)`, [festivalId, kind, owner ?? null]);
  if (!r) throw new AppError(404, 'NO_ACCOUNT', kind === 'attendee_wallet' ? 'This account has no wallet' : 'Ledger account missing');
  return r.id;
}

/**
 * Runs `work` at most once per (user, scope, key). The key row commits with the effect. A concurrent duplicate blocks on
 * the primary key until the first finishes, then gets the first one's stored answer. If the first rolls back, its key
 * disappears with it and the retry runs normally.
 */
export async function idempotent<T extends object>(tx: Tx, a: Pick<Actor, 'userId' | 'festivalId'>, scope: string, key: string, body: unknown, work: () => Promise<T>): Promise<T & { replayed: boolean }> {
  const hash = sha256(JSON.stringify(body));
  const fresh = await tx.one('INSERT INTO idempotency_keys (user_id, scope, key, festival_id, request_hash) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING key', [a.userId, scope, key, a.festivalId, hash]);
  if (!fresh) {
    const seen = (await tx.one('SELECT request_hash, response FROM idempotency_keys WHERE user_id = $1 AND scope = $2 AND key = $3', [a.userId, scope, key]))!;
    if (!hash.equals(seen.requestHash)) throw new AppError(422, 'IDEMPOTENCY_MISMATCH', 'This idempotency key was already used for a different request');
    return { ...(seen.response as T), replayed: true };
  }
  const result = await work();
  await tx.q('UPDATE idempotency_keys SET response = $4 WHERE user_id = $1 AND scope = $2 AND key = $3', [a.userId, scope, key, JSON.stringify(result)]);
  return { ...result, replayed: false };
}

/** Recomputes everything from raw entries and compares it with the cached balances and business records. */
export async function reconcile(d: Db, festivalId: string) {
  const r = (await d.one(
    `WITH e AS (SELECT account_id, sum(amount_paise) AS s FROM ledger_entries WHERE festival_id = $1 GROUP BY 1),
          acc AS (SELECT a.*, coalesce(e.s, 0) AS computed FROM ledger_accounts a LEFT JOIN e ON e.account_id = a.id WHERE a.festival_id = $1),
          last AS (SELECT DISTINCT ON (account_id) account_id, balance_after FROM ledger_entries WHERE festival_id = $1 ORDER BY account_id, id DESC)
     SELECT (SELECT count(*) FROM acc) AS accounts, (SELECT count(*) FROM ledger_transactions WHERE festival_id = $1) AS transactions, (SELECT count(*) FROM ledger_entries WHERE festival_id = $1) AS entries,
       (SELECT count(*) FROM acc WHERE computed <> balance_paise) AS balance_mismatches,
       (SELECT count(*) FROM acc JOIN last l ON l.account_id = acc.id WHERE l.balance_after <> acc.balance_paise) AS running_mismatches,
       (SELECT count(*) FROM (SELECT transaction_id FROM ledger_entries WHERE festival_id = $1 GROUP BY 1 HAVING sum(amount_paise) <> 0) x) AS unbalanced,
       (SELECT count(*) FROM acc WHERE kind <> 'mock_funding' AND balance_paise < 0) AS negative_balances,
       (SELECT coalesce(sum(balance_paise), 0) FROM acc) AS net_total,
       (SELECT coalesce(sum(balance_paise), 0) FROM acc WHERE kind = 'attendee_wallet') AS wallets_paise,
       (SELECT coalesce(sum(balance_paise), 0) FROM acc WHERE kind = 'vendor_proceeds') AS vendors_paise,
       (SELECT -coalesce(sum(balance_paise), 0) FROM acc WHERE kind = 'mock_funding') AS issued_paise,
       (SELECT coalesce(sum(amount_paise), 0) FROM mock_topups WHERE festival_id = $1 AND status = 'succeeded') AS topups_paise,
       (SELECT coalesce(sum(amount_paise), 0) FROM payments WHERE festival_id = $1) AS sales_paise,
       (SELECT coalesce(sum(amount_paise), 0) FROM refunds WHERE festival_id = $1 AND status = 'approved') AS refunds_paise,
       (SELECT coalesce(sum(refunded_paise), 0) FROM payments WHERE festival_id = $1) AS refunded_on_payments`, [festivalId])) as Record<string, number>;
  const checks = [
    { name: 'Every transaction balances to zero', ok: r.unbalanced === 0, detail: `${r.unbalanced} unbalanced of ${r.transactions}` },
    { name: 'Cached balances equal the sum of entries', ok: r.balanceMismatches === 0, detail: `${r.balanceMismatches} mismatches in ${r.accounts} accounts` },
    { name: 'Running balances match the latest entry', ok: r.runningMismatches === 0, detail: `${r.runningMismatches} mismatches` },
    { name: 'No wallet or stall is negative', ok: r.negativeBalances === 0, detail: `${r.negativeBalances} negative` },
    { name: 'All accounts net to zero', ok: r.netTotal === 0, detail: `net ${r.netTotal} paise` },
    { name: 'Money issued equals confirmed top-ups', ok: r.issuedPaise === r.topupsPaise, detail: `${r.issuedPaise} vs ${r.topupsPaise} paise` },
    { name: 'Stall proceeds equal sales minus refunds', ok: r.vendorsPaise === r.salesPaise - r.refundsPaise && r.refundsPaise === r.refundedOnPayments, detail: `${r.vendorsPaise} vs ${r.salesPaise - r.refundsPaise} paise` },
  ];
  return { ok: checks.every((c) => c.ok), checks, totals: r, checkedAt: new Date().toISOString() };
}
