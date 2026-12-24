import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { api, bookingBody, closeAll, listen, person, world, type Api } from './helpers.ts';
import type { World } from '../../apps/api/src/modules/simulation/world.ts';

let w: World; let su: Record<'president' | 'gensec' | 'cultsec', Api>;
beforeAll(listen); afterAll(closeAll);
beforeEach(async () => { w = await world(); const [president, gensec, cultsec] = await Promise.all((['su_president', 'su_gensec', 'su_cultsec'] as const).map(async (r) => api(await person(w, r)))); su = { president, gensec, cultsec }; });

/** Who may open each route, in the order president, gen sec, cult sec. */
const MATRIX: [string, boolean, boolean, boolean][] = [
  ['/admin/overview', true, true, true], ['/passes/tracker', true, true, true], ['/passes', true, true, true], ['/bookings', true, true, true], ['/announcements', true, true, true], ['/admin/staff', true, true, true], ['/checkpoints', true, true, true],
  ['/admin/exports/bookings', true, true, true], ['/admin/exports/ledger', true, true, false], ['/admin/reconciliation', true, true, false], ['/admin/ledger', true, true, false], ['/refunds', true, true, false], ['/vendors', true, true, false], ['/venues/maintenance', true, true, false],
  ['/guests', true, false, true],
  ['/admin/users', false, false, false], ['/admin/audit-logs', false, false, false], ['/admin/security', false, false, false], ['/admin/clubs', false, false, false], ['/admin/simulation', false, false, false],
];
describe('SU roles', () => {
  it.each(MATRIX)('GET %s: president %s, gen sec %s, cult sec %s', async (path, ...allowed) => {
    for (const [i, c] of [su.president, su.gensec, su.cultsec].entries()) expect([i, (await c.get(path)).status]).toEqual([i, allowed[i] ? 200 : 403]);
  });
  it('cannot give anyone a role or change settings', async () => {
    const p = await person(w);
    for (const c of Object.values(su)) { await c.post(`/admin/users/${p.userId}/role`, { role: 'admin' }).expect(403); await c.post('/admin/users', { fullName: 'New Admin', email: 'new@example.com', password: 'long-enough-1', role: 'admin' }).expect(403); await c.put('/admin/festival', {}).expect(403); await c.post('/admin/demo/reset').expect(403); }
  });
  it('leaves money out of the overview for the Cult Sec', async () => {
    const [full, cult] = await Promise.all([su.gensec, su.cultsec].map(async (c) => (await c.get('/admin/overview').expect(200)).body.data));
    expect(full.metrics).toHaveProperty('salesPaise'); expect(full.stalls.length).toBeGreaterThan(0);
    expect(cult.metrics).toHaveProperty('onCampus'); expect(JSON.stringify(cult)).not.toMatch(/salesPaise|topupsPaise|proceedsPaise|netPaise/); expect(cult.stalls).toEqual([]);
  });
  it('decides bookings from any SU role and names the role that set BST', async () => {
    const club = await api(w.clubs[0]);
    for (const [i, [c, name]] of ([[su.president, 'SU President'], [su.gensec, 'SU Gen Sec'], [su.cultsec, 'SU Cult Sec']] as const).entries()) {
      const b = (await club.post('/bookings', bookingBody(w, 4 + i * 4, 2)).expect(201)).body.data; await c.post(`/bookings/${b.id}/approve`).expect(200);
      await c.put('/bst', { minutes: 20 }).expect(200); expect((await club.get('/bst')).body.data.setBy).toBe(name);
    }
    expect((await su.cultsec.get('/notifications')).body.data.items.filter((n: { title: string }) => n.title === 'New booking request')).toHaveLength(3);
  });
});
