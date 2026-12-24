import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, closeAll, db, listen, person, server, world } from './helpers.ts';
import { seedDemo } from '../../apps/api/src/modules/simulation/demo.ts';
import { reconcile } from '../../apps/api/src/modules/wallet/ledger.ts';

const PW = 'FestOS-demo-2026';
const login = (email: string, password = PW) => request(server).post('/api/v1/auth/login').send({ email, password });
let festivalId: string;
beforeAll(async () => { festivalId = (await seedDemo({ attendees: 30, payments: 40 })).festivalId; await listen(); });
afterAll(closeAll);

describe('seed data', () => {
  it('produces a ledger that reconciles', async () => { expect((await reconcile(db, festivalId)).ok).toBe(true); });
  it('keeps occupancy counters equal to active admissions', async () => {
    expect(await db.q(`SELECT v.name FROM venues v WHERE v.festival_id=$1 AND v.occupancy <> (SELECT count(*) FROM admissions a WHERE a.venue_id=v.id AND a.exited_at IS NULL)`, [festivalId])).toEqual([]);
  });
});
describe('authentication', () => {
  it.each([['admin', 'admin'], ['su.president', 'su_president'], ['su.gensec', 'su_gensec'], ['su.cultsec', 'su_cultsec'], ['music.club', 'club'], ['rolls.vendor', 'vendor'], ['aanya', 'attendee'], ['security', 'security'], ['guest', 'guest']])('%s signs in with role %s', async (who, role) => {
    const r = await login(`${who}@demo.festos.example`).expect(200);
    expect(r.body.data.user.role).toBe(role);
    expect(r.headers['set-cookie'][0]).toMatch(/HttpOnly/); expect(r.headers['set-cookie'][0]).toMatch(/SameSite=Lax/);
    expect(JSON.stringify(r.body)).not.toMatch(/argon2/);
  });
  it('gives the same answer for a wrong password and an unknown account', async () => {
    const a = await login('admin@demo.festos.example', 'nope-nope-1').expect(401); const b = await login('ghost@demo.festos.example', 'nope-nope-1').expect(401);
    expect(a.body.error.message).toBe(b.body.error.message);
  });
  it('blocks an account after ten failures', async () => {
    let last = 0; for (let i = 0; i < 11; i++) last = (await login('victim@demo.festos.example', 'wrong-pass-1')).status;
    expect(last).toBe(429);
  });
  it('ignores a role sent during public registration', async () => {
    const r = await request(server).post('/api/v1/auth/register').send({ fullName: 'Eve Climber', email: 'eve@example.com', password: 'climbing-up-1', role: 'admin' }).expect(201);
    expect(r.body.data.user.role).toBe('attendee');
  });
  it('rejects weak passwords and duplicate emails', async () => {
    await request(server).post('/api/v1/auth/register').send({ fullName: 'Eve Two', email: 'eve2@example.com', password: 'short' }).expect(400);
    await request(server).post('/api/v1/auth/register').send({ fullName: 'Eve Two', email: 'EVE@example.com', password: 'climbing-up-1' }).expect(409);
  });
  it('requires the CSRF token on cookie-authenticated writes and refuses foreign origins', async () => {
    const r = await login('aanya@demo.festos.example'); const cookie = r.headers['set-cookie'][0].split(';')[0];
    await request(server).post('/api/v1/notifications/read').set({ cookie }).send({}).expect(403);
    await request(server).post('/api/v1/auth/login').set({ origin: 'https://evil.example' }).send({ email: 'a@b.co', password: 'x' }).expect(403);
  });
  it('ends the session on logout', async () => {
    const r = await login('aanya@demo.festos.example'); const cookie = r.headers['set-cookie'][0].split(';')[0];
    await request(server).post('/api/v1/auth/logout').set({ cookie, 'x-csrf-token': r.body.data.csrfToken }).expect(200);
    expect((await request(server).get('/api/v1/auth/me').set({ cookie })).body.data).toBeNull();
  });
  it('rejects expired sessions', async () => {
    const w = await world(); const c = await api(await person(w)); await c.get('/wallet').expect(200);
    await db.q(`UPDATE sessions SET expires_at = now() - interval '1 second' WHERE id=$1`, [c.session.sessionId]);
    await c.get('/wallet').expect(401);
  });
  it('resets a password once, through an admin-issued link', async () => {
    const w = await world(); const admin = await api(w.operator); const p = await person(w);
    const { path } = (await admin.post(`/admin/users/${p.userId}/reset-link`).expect(200)).body.data; const token = path.split('/').pop();
    await request(server).post('/api/v1/auth/password-reset/complete').send({ token, password: 'brand-new-pass-1' }).expect(200);
    await request(server).post('/api/v1/auth/password-reset/complete').send({ token, password: 'brand-new-pass-2' }).expect(410);
    await login(p.email, 'brand-new-pass-1').expect(200);
  });
});
describe('authorisation', () => {
  it('refuses anonymous access to protected endpoints', async () => { for (const p of ['/wallet', '/bookings', '/admin/overview', '/guests', '/checkpoints']) await request(server).get(`/api/v1${p}`).expect(401); });
  it('enforces the role matrix on the server', async () => {
    const w = await world(); const as = { attendee: await api(await person(w)), club: await api(w.clubs[0]), vendor: await api(w.stalls[0].actor), security: await api(w.guard) };
    const denied: [keyof typeof as, string][] = [['attendee', '/admin/overview'], ['attendee', '/bookings'], ['attendee', '/checkpoints'], ['attendee', '/vendors/me'], ['club', '/admin/users'], ['club', '/wallet'], ['club', '/vendors/me/orders'], ['vendor', '/admin/reconciliation'], ['vendor', '/guests'], ['vendor', '/passes'], ['security', '/admin/ledger'], ['security', '/refunds'], ['security', '/admin/simulation'], ['security', '/guests']];
    for (const [who, path] of denied) expect([who, path, (await as[who].get(path)).status]).toEqual([who, path, 403]);
    await as.attendee.post('/admin/simulation/start', { scenario: 'normal', seed: 1, speed: 1, intensity: 1 }).expect(403);
    await as.vendor.post('/admin/lab/run', { experiment: 'double_spend' }).expect(403);
  });
  it('does not let a festival header widen access', async () => {
    const [a, b] = [await world(), await world()]; const c = await api(a.operator);
    await c.get('/admin/overview', undefined, { 'x-festival-id': b.festivalId }).expect(401);
  });
  it('suspension ends access immediately', async () => {
    const w = await world(); const admin = await api(w.operator); const p = await person(w); const c = await api(p);
    await admin.post(`/admin/users/${p.userId}/status`, { status: 'suspended' }).expect(200);
    await c.get('/wallet').expect(401);
    expect(await db.one(`SELECT action FROM audit_logs WHERE festival_id=$1 AND action='user.suspend' AND entity_id=$2`, [w.festivalId, p.userId])).toBeTruthy();
  });
  it('does not leak internals in errors', async () => {
    const w = await world(); const c = await api(w.operator); const r = await c.get(`/bookings/not-a-uuid`).expect(400);
    expect(JSON.stringify(r.body)).not.toMatch(/select|node_modules|stack/i);
    const inj = await c.get(`/admin/users?search=${encodeURIComponent("'; DROP TABLE users; --")}`).expect(200); expect(inj.body.data).toEqual([]);
  });
  it('audit and ledger history cannot be edited or deleted', async () => {
    await expect(db.q('DELETE FROM audit_logs')).rejects.toThrow(/append-only/); await expect(db.q('UPDATE ledger_entries SET amount_paise = 1')).rejects.toThrow(/append-only/);
    await expect(db.q('UPDATE ledger_accounts SET balance_paise = 999999')).rejects.toThrow(/only through ledger entries/);
  });
});
