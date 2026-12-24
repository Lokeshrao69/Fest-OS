import request from 'supertest';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import { createServer } from 'node:http';
import { createApp } from '../../apps/api/src/app.ts';
import { db, pool, withTx } from '../../apps/api/src/database/pool.ts';
import { createSession, type Actor } from '../../apps/api/src/security/session.ts';
import { buildWorld, synthetic, type World } from '../../apps/api/src/modules/simulation/world.ts';
import { settleTopup, startTopup } from '../../apps/api/src/modules/wallet/service.ts';
import { reconcile } from '../../apps/api/src/modules/wallet/ledger.ts';
import type { Role } from '@festos/shared';
import { expect } from 'vitest';

export { db, pool, withTx };
export const server: Server = createServer(createApp());
export const listen = () => new Promise<void>((r) => { server.listen(0, '127.0.0.1', r); });
export const closeAll = async () => { await new Promise((r) => { server.close(r); server.closeAllConnections(); }); await pool.end(); };
export const key = () => randomUUID();
export const world = (name = 't') => withTx((tx) => buildWorld(tx, `${name}-${randomUUID().slice(0, 8)}`, 'Test festival'));
export const person = (w: World, role: Role = 'attendee') => withTx((tx) => synthetic(tx, w.festivalId, role, 'Test Person'));
export const fund = async (a: Actor, paise: number) => { const t = await startTopup(a, paise, key()); await settleTopup(a, t.id, 'success'); };

/** HTTP client carrying a real session cookie and CSRF token for the given actor. */
export async function api(a: Actor) {
  const s = await createSession(db, a.userId);
  const call = (method: 'get' | 'post' | 'put' | 'patch' | 'delete') => (path: string, body?: object, headers: Record<string, string> = {}) => {
    const r = request(server)[method](`/api/v1${path}`).set({ cookie: `fest_sid=${s.token}`, 'x-csrf-token': s.csrfToken, 'x-festival-id': a.festivalId, 'idempotency-key': key(), ...headers });
    return body ? r.send(body) : r;
  };
  return { get: call('get'), post: call('post'), put: call('put'), patch: call('patch'), delete: call('delete'), session: s };
}
export type Api = Awaited<ReturnType<typeof api>>;
export async function makeOrder(w: World, payer: Api, stall = 1, quantity = 1) {
  const s = w.stalls[stall]; const vendor = await api(s.actor);
  const o = (await vendor.post('/vendor/orders', { items: [{ itemId: s.items[0].id, quantity }] }).expect(201)).body.data;
  const t = (await payer.post(`/payment-requests/${o.requestId}/authorise`).expect(200)).body.data;
  return { vendor, order: o, body: { token: t.token as string, orderId: o.orderId as string, amountPaise: o.totalPaise as number } };
}
export const walletOf = async (a: Actor) => (await db.one(`SELECT balance_paise FROM ledger_accounts WHERE user_id=$1`, [a.userId]))!.balancePaise as number;
export const proceedsOf = async (vendorId: string) => (await db.one(`SELECT balance_paise FROM ledger_accounts WHERE vendor_id=$1`, [vendorId]))!.balancePaise as number;
export async function expectReconciled(w: World) { const r = await reconcile(db, w.festivalId); expect(r.checks.filter((c) => !c.ok)).toEqual([]); }
export const tally = (rs: { status: number; body: { error?: { code: string } } }[]) => rs.reduce<Record<string, number>>((m, r) => { const k = r.body.error?.code ?? String(r.status); m[k] = (m[k] ?? 0) + 1; return m; }, {});
export const bookingBody = (w: World, startHour: number, hours: number, o: Record<string, unknown> = {}) => {
  const d = new Date(Date.now() + 5 * 86_400_000); d.setUTCHours(0, 0, 0, 0); const start = +d + startHour * 3_600_000;
  return { venueId: w.venues['lecture-hall-101'], title: 'Test booking', purpose: 'Integration test', category: 'Technology', startTime: new Date(start).toISOString(), endTime: new Date(start + hours * 3_600_000).toISOString(), headcount: 50, ...o };
};
