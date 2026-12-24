import { Router } from 'express';
import { z } from 'zod';
import { formatPaise } from '@festos/shared';
import { db, withTx } from '../../database/pool.ts';
import { h, me, parse } from '../../middleware/http.ts';
import { createSession, type Actor } from '../../security/session.ts';
import { passCredential, randomToken } from '../../security/tokens.ts';
import { conflict } from '../../utilities/errors.ts';
import { audit } from '../audit/service.ts';
import { createBooking } from '../bookings/service.ts';
import { authorise, createOrder } from '../payments/service.ts';
import { reconcile } from '../wallet/ledger.ts';
import { settleTopup, startTopup } from '../wallet/service.ts';
import { purgeFestival } from './demo.ts';
import { buildWorld, synthetic, type World } from './world.ts';

/**
 * Security lab. Each experiment builds a throwaway festival, then fires real HTTP requests at this very server over
 * loopback, through the full stack: session cookie, CSRF, validation, rate limiting, services, PostgreSQL.
 * The verdict is computed from database state afterwards, never from the responses alone.
 */
interface Shot { label: string; status: number; code: string; ms: number; replayed?: boolean }
interface Fact { label: string; expected: string; actual: string; ok: boolean }
type Send = (path: string, body: unknown, headers?: Record<string, string>) => Promise<{ status: number; ms: number; body: { data?: Record<string, unknown>; error?: { code: string } } }>;

async function client(base: string, a: Actor): Promise<Send> {
  const s = await createSession(db, a.userId, { ip: '127.0.0.1', userAgent: 'festos-lab' });
  return async (path, body, headers = {}) => {
    const t = performance.now();
    const r = await fetch(`${base}/api/v1${path}`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: `fest_sid=${s.token}`, 'x-csrf-token': s.csrfToken, 'x-festival-id': a.festivalId, ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
    return { status: r.status, ms: Math.round(performance.now() - t), body: await r.json() as never };
  };
}
const shot = (label: string, r: Awaited<ReturnType<Send>>): Shot => ({ label, status: r.status, ms: r.ms, code: r.body.error?.code ?? String(r.body.data?.result ?? (r.body.data?.replayed ? 'ORIGINAL_RETURNED' : 'SUCCESS')), replayed: !!r.body.data?.replayed });
const fact = (label: string, expected: string | number, actual: string | number): Fact => ({ label, expected: String(expected), actual: String(actual), ok: String(expected) === String(actual) });
const key = () => `lab-${randomToken().slice(0, 24)}`;
const balance = async (id: string, col: 'user_id' | 'vendor_id') => (await db.one(`SELECT balance_paise FROM ledger_accounts WHERE ${col}=$1`, [id]))!.balancePaise as number;
const attendee = (w: World) => withTx((tx) => synthetic(tx, w.festivalId, 'attendee', 'Lab attendee'));
async function topup(a: Actor, paise: number) { const t = await startTopup(a, paise, key()); await settleTopup(a, t.id, 'success'); }
/** Roll Republic, Paneer Kathi Roll, ₹120. */
async function order(w: World, payer: Actor, stall = 1) {
  const s = w.stalls[stall]; const item = s.items[0];
  const o = await createOrder(s.actor, [{ itemId: item.id, quantity: 1 }], key());
  const { token } = await authorise(payer, o.requestId);
  return { stall: s.actor, body: { token, orderId: o.orderId, amountPaise: item.pricePaise }, paise: item.pricePaise };
}

const EXPERIMENTS: Record<string, (w: World, base: string, n: number) => Promise<{ title: string; shots: Shot[]; facts: Fact[] }>> = {
  async double_spend(w, base, n) {
    const p = await attendee(w); await topup(p, 50_000); const o = await order(w, p); const send = await client(base, o.stall);
    const rs = await Promise.all(Array.from({ length: n }, () => send('/payments/redeem', o.body, { 'idempotency-key': key() })));
    return { title: `${n} simultaneous redemptions of one ${formatPaise(o.paise)} code`, shots: rs.map((r, i) => shot(`Terminal ${i + 1}`, r)), facts: [
      fact('Successful redemptions', 1, rs.filter((r) => r.status === 200).length), fact('Payments recorded', 1, (await db.one('SELECT count(*) AS n FROM payments WHERE order_id=$1', [o.body.orderId]))!.n),
      fact('Attendee wallet, from ₹500', formatPaise(50_000 - o.paise), formatPaise(await balance(p.userId, 'user_id'))), fact('Stall received', formatPaise(o.paise), formatPaise(await balance(o.stall.vendorIds[0], 'vendor_id')))] };
  },
  async overspend(w, base, n) {
    const p = await attendee(w); await topup(p, 30_000); // enough for two ₹120 orders, never three
    const os = []; for (let i = 0; i < n; i++) os.push(await order(w, p)); const send = await client(base, os[0].stall);
    const rs = await Promise.all(os.map((o) => send('/payments/redeem', o.body, { 'idempotency-key': key() })));
    return { title: `${n} different codes race for a ₹300 wallet`, shots: rs.map((r, i) => shot(`Order ${i + 1}`, r)), facts: [
      fact('Orders the wallet can cover', Math.min(2, n), rs.filter((r) => r.status === 200).length), fact('Final balance', formatPaise(30_000 - Math.min(2, n) * 12_000), formatPaise(await balance(p.userId, 'user_id')))] };
  },
  async duplicate_topup(w, base, n) {
    const p = await attendee(w); const send = await client(base, p); const k = key();
    const starts = await Promise.all(Array.from({ length: n }, () => send('/wallet/topups', { amountPaise: 50_000 }, { 'idempotency-key': k })));
    const id = String(starts[0].body.data!.id); const rs = await Promise.all(Array.from({ length: n }, () => send(`/wallet/topups/${id}/confirm`, { outcome: 'success' })));
    return { title: `One ₹500 top-up confirmed ${n} times at once`, shots: rs.map((r, i) => shot(`Callback ${i + 1}`, r)), facts: [
      fact('Distinct top-ups created', 1, new Set(starts.map((s) => s.body.data?.id)).size), fact('Callbacks that moved money', 1, rs.filter((r) => r.body.data?.replayed === false).length), fact('Wallet balance', '₹500', formatPaise(await balance(p.userId, 'user_id')))] };
  },
  async booking_race(w, base, n) {
    const start = new Date(Date.now() + 2 * 86_400_000); start.setMinutes(0, 0, 0); const ids: string[] = [];
    for (let i = 0; i < n; i++) { const s = +start + (i % 4) * 900_000; ids.push((await createBooking(w.clubs[i % 2], { venueId: w.venues['main-auditorium'], title: `Rival request ${i + 1}`, purpose: 'Lab request', category: 'Music', startTime: new Date(s).toISOString(), endTime: new Date(s + 7_200_000).toISOString(), headcount: 100, needsProjector: false, needsAudio: false, needsMics: false, needsStage: false, needsAccessible: false, equipmentNotes: '', notes: '', setupMinutes: 0, cleanupMinutes: 0, asDraft: false })).id); }
    const send = await client(base, w.operator);
    const rs = await Promise.all(ids.map((id) => send(`/bookings/${id}/approve`, {})));
    return { title: `${n} overlapping bookings approved at the same instant`, shots: rs.map((r, i) => shot(`Request ${i + 1}`, r)), facts: [
      fact('Approvals returned', 1, rs.filter((r) => r.status === 200).length), fact('Approved in the database', 1, (await db.one(`SELECT count(*) AS n FROM bookings WHERE id=ANY($1) AND status='approved'`, [ids]))!.n), fact('Losers still pending', n - 1, (await db.one(`SELECT count(*) AS n FROM bookings WHERE id=ANY($1) AND status='pending'`, [ids]))!.n)] };
  },
  async duplicate_checkin(w, base, n) {
    const p = await attendee(w); const send = await client(base, w.guard); const body = { credential: passCredential(p.passId!, 1), checkpointId: w.checkpoints['library-lawns'] };
    const rs = await Promise.all(Array.from({ length: n }, () => send('/check-ins', body)));
    return { title: `One pass scanned ${n} times at once`, shots: rs.map((r, i) => shot(`Scanner ${i + 1}`, r)), facts: [
      fact('Admissions approved', 1, rs.filter((r) => r.body.data?.result === 'approved').length), fact('Active admissions stored', 1, (await db.one('SELECT count(*) AS n FROM admissions WHERE pass_id=$1 AND exited_at IS NULL', [p.passId]))!.n), fact('Venue occupancy', 1, (await db.one('SELECT occupancy FROM venues WHERE id=$1', [w.venues['library-lawns']]))!.occupancy)] };
  },
  async token_abuse(w, base) {
    const p = await attendee(w); await topup(p, 100_000); const send = await client(base, w.stalls[1].actor); const thief = await client(base, w.stalls[0].actor);
    const go = (s: Send, body: unknown, k = key()) => s('/payments/redeem', body, { 'idempotency-key': k }); const shots: Shot[] = [];
    const a = await order(w, p);
    const forged = await go(send, { ...a.body, token: randomToken() }); shots.push(shot('Forged code', forged));
    const stolen = await go(thief, a.body); shots.push(shot('Code scanned by another stall', stolen));
    const inflated = await go(send, { ...a.body, amountPaise: a.paise * 5 }); shots.push(shot('Stall raises the amount', inflated));
    await db.q(`UPDATE payment_tokens SET expires_at = now() - interval '1 second' WHERE request_id=(SELECT id FROM payment_requests WHERE order_id=$1) AND status='active'`, [a.body.orderId]);
    const expired = await go(send, a.body); shots.push(shot('Expired code', expired));
    const b = await order(w, p); const k = key(); const good = await go(send, b.body, k); shots.push(shot('Genuine payment', good));
    const replay = await go(send, b.body); shots.push(shot('Replay of the used code', replay));
    const retry = await go(send, b.body, k); shots.push(shot('Honest retry, same key', retry));
    return { title: 'Seven attempts to misuse a payment code', shots, facts: [
      fact('Attacks rejected', 5, [forged, stolen, inflated, expired, replay].filter((r) => r.status >= 400 && r.status < 500).length), fact('Retry returned the original receipt', String(good.body.data?.paymentId), String(retry.body.data?.paymentId)),
      fact('Total charged', formatPaise(b.paise), formatPaise(100_000 - await balance(p.userId, 'user_id')))] };
  },
};
let running = false;
export const labRoutes = Router();
labRoutes.post('/run', h(async (req) => {
  const a = me(req); const p = parse(z.object({ experiment: z.enum(Object.keys(EXPERIMENTS) as [string, ...string[]]), concurrency: z.int().min(2).max(20).default(10) }), req.body);
  if (running) throw conflict('LAB_BUSY', 'Another experiment is running');
  running = true;
  try {
    const world = await withTx((tx) => buildWorld(tx, `lab-${Date.now().toString(36)}`, 'Security lab', { stalls: 2 }));
    try {
      const out = await EXPERIMENTS[p.experiment](world, `http://127.0.0.1:${req.socket.localPort}`, p.concurrency);
      const ledger = await reconcile(db, world.festivalId);
      const facts = [...out.facts, fact('Ledger checks passed', ledger.checks.length, ledger.checks.filter((c) => c.ok).length)];
      const passed = facts.every((f) => f.ok) && out.shots.every((s) => s.status < 500);
      await audit(db, a, 'lab.run', 'lab', p.experiment, { passed, requests: out.shots.length });
      return { experiment: p.experiment, ...out, facts, passed, ranAt: new Date().toISOString() };
    } finally { await withTx((tx) => purgeFestival(tx, world.festivalId)); }
  } finally { running = false; }
}));
