import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SCENARIOS } from '@festos/shared';
import request from 'supertest';
import { api, closeAll, db, listen, server, withTx } from './helpers.ts';
import { createFestival, newFestivalSchema } from '../../apps/api/src/modules/festivals/service.ts';
import { purgeFestival, seedDemo } from '../../apps/api/src/modules/simulation/demo.ts';
import { reconcile } from '../../apps/api/src/modules/wallet/ledger.ts';
import type { Actor } from '../../apps/api/src/security/session.ts';

let admin: Awaited<ReturnType<typeof api>>; let home: string;
beforeAll(async () => { home = (await seedDemo({ attendees: 20, payments: 20 })).festivalId; await listen(); const u = (await db.one(`SELECT id FROM users WHERE email='admin@demo.festos.example'`))!; admin = await api({ userId: u.id, festivalId: home } as Actor); });
afterAll(closeAll);
const fingerprint = async () => db.one(`SELECT (SELECT count(*) FROM users u JOIN festival_memberships m ON m.user_id=u.id WHERE m.festival_id=$1) AS users, (SELECT count(*) FROM payments WHERE festival_id=$1) AS payments, (SELECT count(*) FROM scans WHERE festival_id=$1) AS scans, (SELECT count(*) FROM bookings WHERE festival_id=$1) AS bookings, (SELECT sum(balance_paise) FROM ledger_accounts WHERE festival_id=$1 AND kind='vendor_proceeds') AS proceeds`, [home]);

describe('Demo campus', () => {
  it('offers classrooms for booking without putting them on the map', async () => {
    const rooms = ['F103', 'F105', 'G102', 'G107', 'G201', 'G207', 'F201', 'F207']; const venues = (await admin.get('/venues').expect(200)).body.data as { name: string; bookable: boolean }[];
    expect(venues.filter((v) => v.bookable).map((v) => v.name)).toEqual(expect.arrayContaining(rooms));
    const map = (await admin.get('/public/map').expect(200)).body.data.venues as { name: string }[]; expect(map.map((v) => v.name)).toEqual(expect.arrayContaining(['G101', 'F102', 'Gaming Arena'])); expect(map.filter((v) => rooms.includes(v.name))).toEqual([]);
  });
});
describe('FestPulse', () => {
  it.each(SCENARIOS.map((s) => s.id))('%s runs on real services, stays isolated and resets cleanly', async (scenario) => {
    const before = await fingerprint(); const { id, festivalId } = (await admin.post('/admin/simulation/start', { scenario, seed: 42, speed: 10, intensity: 3 }).expect(201)).body.data;
    await admin.post('/admin/simulation/start', { scenario, seed: 1, speed: 1, intensity: 1 }).expect(409);
    const ticks = async () => (await admin.get(`/admin/simulation/${id}/status`)).body.data.tick as number;
    await expect.poll(ticks, { timeout: 12_000, interval: 200 }).toBeGreaterThan(4); await admin.post(`/admin/simulation/${id}/pause`).expect(200); const s = (await admin.get(`/admin/simulation/${id}/status`)).body.data;
    expect(s.error).toBeNull(); expect(s.tick).toBeGreaterThan(2); expect(s.stats.operations).toBeGreaterThan(5); expect((await reconcile(db, festivalId)).ok).toBe(true);
    await admin.post(`/admin/simulation/${id}/resume`).expect(200); await admin.post(`/admin/simulation/${id}/stop`).expect(200); await admin.post(`/admin/simulation/${id}/reset`).expect(200);
    expect(await db.one('SELECT id FROM festivals WHERE id=$1', [festivalId])).toBeUndefined(); expect(await fingerprint()).toEqual(before);
  });
  it.each(['double_spend', 'overspend', 'duplicate_topup', 'booking_race', 'duplicate_checkin', 'token_abuse'])('security lab: %s', async (experiment) => {
    const r = (await admin.post('/admin/lab/run', { experiment, concurrency: 8 }).expect(200)).body.data; expect(r.facts.filter((f: { ok: boolean }) => !f.ok)).toEqual([]); expect(r.passed).toBe(true);
  });
  it('starts a real festival from an empty database, once', async () => {
    const input = newFestivalSchema.parse({ name: 'Real Fest', startsOn: '2027-02-01', endsOn: '2027-02-03', campusCapacity: 5000, adminName: 'First Admin', adminEmail: 'first@real.example', adminPassword: 'a-long-password-1' });
    await expect(createFestival(input)).rejects.toMatchObject({ code: 'FESTIVAL_EXISTS' }); // the demo festival is present
    await withTx(async (tx) => { await purgeFestival(tx, home); });
    const { festivalId, adminId } = await createFestival(input); expect((await db.one('SELECT kind FROM festivals WHERE id=$1', [festivalId]))!.kind).toBe('production');
    const login = await request(server).post('/api/v1/auth/login').send({ email: 'first@real.example', password: 'a-long-password-1' }); expect(login.status).toBe(200);
    const real = await api({ userId: adminId, festivalId } as Actor); const club = (await real.post('/admin/clubs', { name: 'Quiz Club', category: 'Literary' }).expect(201)).body.data;
    await real.post('/admin/users', { fullName: 'Quiz Lead', email: 'quiz@real.example', password: 'a-long-password-2', role: 'club', clubId: club.id }).expect(201);
    const lead = (await db.one(`SELECT id FROM users WHERE email='quiz@real.example'`))!; await (await api({ userId: lead.id, festivalId } as Actor)).post('/admin/clubs', { name: 'Nope', category: '' }).expect(403);
    await real.get('/admin/overview').expect(200); expect((await reconcile(db, festivalId)).ok).toBe(true);
  });
  it('refuses to purge a production festival', async () => {
    const id = (await db.one(`INSERT INTO festivals (slug, name, kind, starts_on, ends_on) VALUES ('real','Real','production','2027-01-01','2027-01-02') RETURNING id`))!.id; await expect(db.q('DELETE FROM festivals WHERE id=$1', [id])).rejects.toThrow(/production/);
  });
});
