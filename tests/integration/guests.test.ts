import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { api, closeAll, db, listen, person, server, world, type Api } from './helpers.ts';
import { passCredential } from '../../apps/api/src/security/tokens.ts';
import type { World } from '../../apps/api/src/modules/simulation/world.ts';

let w: World; let admin: Api; let guard: Api;
beforeAll(listen); afterAll(closeAll);
beforeEach(async () => { w = await world(); admin = await api(w.operator); guard = await api(w.guard); });
const guest = (o = {}) => ({ name: 'Test Guest', category: 'performer', coordinatorName: 'C', coordinatorPhone: '000', arrivalDetails: '', departureDetails: '', accommodation: 'Room 4', transport: '', reportingPlace: 'Gate', specialRequirements: '', internalNotes: 'SECRET NOTE', ...o });
const pub = (m: 'get' | 'post', p: string) => request(server)[m](`/api/v1/invitations/${p}`);
const scanIn = (c: Api, credential: string, venue: string) => c.post('/check-ins', { credential, checkpointId: w.checkpoints[venue] });
const scanOut = (c: Api, credential: string, venue: string) => c.post('/check-outs', { credential, checkpointId: w.checkpoints[venue] });
const occupancy = async (v: string) => (await db.one('SELECT occupancy FROM venues WHERE id=$1', [w.venues[v]]))!.occupancy as number;

describe('invitations', () => {
  it('runs from draft to pass to check-in', async () => {
    const { id } = (await admin.post('/guests', guest()).expect(201)).body.data; const { path } = (await admin.post(`/guests/${id}/invitations`).expect(200)).body.data; const token = path.split('/').pop();
    const view = (await pub('get', token).expect(200)).body.data; expect(view).toMatchObject({ invitationStatus: 'invited', pass: null, accommodation: 'Room 4' }); expect(JSON.stringify(view)).not.toContain('SECRET');
    const rs = await Promise.all([pub('post', `${token}/accept`), pub('post', `${token}/accept`)]); rs.forEach((r) => expect(r.status).toBe(200));
    const pass = rs[0].body.data.pass; expect(pass).toMatchObject({ passType: 'performer', status: 'active' }); expect(pass.credential).not.toContain('Test Guest');
    expect((await db.one('SELECT count(*) AS n FROM passes WHERE guest_id=$1', [id]))!.n).toBe(1);
    expect((await scanIn(guard, pass.credential, 'campus').expect(200)).body.data).toMatchObject({ result: 'approved', holder: 'Test Guest' });
    expect((await admin.get('/admin/overview')).body.data.metrics.guestsArrived).toBe(1);
    await admin.post(`/guests/${id}/cancel`).expect(200); await pub('get', token).expect(410); expect((await scanIn(guard, pass.credential, 'backstage')).body.data.result).toBe('revoked');
  });
  it('declines, replaces old links and keeps clubs apart', async () => {
    const club = await api(w.clubs[0]); const rival = await api(w.clubs[1]); const { id } = (await club.post('/guests', guest()).expect(201)).body.data;
    const one = (await club.post(`/guests/${id}/invitations`)).body.data.path.split('/').pop(); const two = (await club.post(`/guests/${id}/invitations`)).body.data.path.split('/').pop();
    await pub('get', one).expect(410); await pub('post', `${two}/decline`).expect(200); await pub('post', `${two}/accept`).expect(409);
    await rival.put(`/guests/${id}`, guest({ name: 'Hijack' })).expect(404); expect((await rival.get('/guests')).body.data).toEqual([]);
  });
});
describe('check-in', () => {
  it('admits a pass once under concurrent scans', async () => {
    const p = await person(w); const cred = passCredential(p.passId!, 1);
    const rs = await Promise.all(Array.from({ length: 10 }, () => scanIn(guard, cred, 'gaming-arena'))); const results = rs.map((r) => r.body.data.result).sort();
    expect(results.filter((r) => r === 'approved')).toHaveLength(1); expect(results.filter((r) => r === 'already_inside')).toHaveLength(9); expect(await occupancy('gaming-arena')).toBe(1);
  });
  it('never exceeds capacity when many people arrive together', async () => {
    await db.q('UPDATE venues SET capacity=5 WHERE id=$1', [w.venues['workshop-lab']]); const people = await Promise.all(Array.from({ length: 12 }, () => person(w)));
    const rs = await Promise.all(people.map((p) => scanIn(guard, passCredential(p.passId!, 1), 'workshop-lab')));
    expect(rs.filter((r) => r.body.data.result === 'approved')).toHaveLength(5); expect(rs.filter((r) => r.body.data.result === 'at_capacity')).toHaveLength(7); expect(await occupancy('workshop-lab')).toBe(5);
  });
  it('tracks exits, transfers and cumulative visits separately', async () => {
    const p = await person(w); const c = passCredential(p.passId!, 1); const r = async (x: ReturnType<typeof scanIn>) => (await x).body.data.result;
    expect(await r(scanOut(guard, c, 'gaming-arena'))).toBe('not_inside');
    expect(await r(scanIn(guard, c, 'campus'))).toBe('approved'); expect(await r(scanIn(guard, c, 'gaming-arena'))).toBe('approved'); expect(await r(scanIn(guard, c, 'food-court'))).toBe('approved');
    expect([await occupancy('campus'), await occupancy('gaming-arena'), await occupancy('food-court')]).toEqual([1, 0, 1]);
    expect(await r(scanOut(guard, c, 'campus'))).toBe('exit_recorded'); expect([await occupancy('campus'), await occupancy('food-court')]).toEqual([0, 0]);
    const o = (await admin.get('/admin/occupancy')).body.data; for (const v of o) expect(v.occupancy).toBe(v.counted); expect(o.find((v: { name: string }) => v.name === 'Gaming Arena').visits).toBe(1);
  });
  it('explains every refusal', async () => {
    const p = await person(w); const c = passCredential(p.passId!, 1); const result = async (cred: string, v = 'gaming-arena') => (await scanIn(guard, cred, v)).body.data.result;
    expect(await result(c.slice(0, -2) + 'xx')).toBe('invalid'); expect(await result('hello world')).toBe('invalid'); expect(await result(c, 'backstage')).toBe('wrong_zone');
    await admin.post(`/venues/${w.venues['gaming-arena']}/admissions`, { paused: true }).expect(200); expect(await result(c)).toBe('paused');
    await admin.post(`/passes/${p.passId}/regenerate`).expect(200); expect(await result(c, 'food-court')).toBe('revoked'); expect(await result(passCredential(p.passId!, 2), 'food-court')).toBe('approved');
    await admin.post(`/passes/${p.passId}/revoke`).expect(200); expect(await result(passCredential(p.passId!, 2))).toBe('revoked');
    const q = await person(w); await db.q(`UPDATE passes SET valid_from = now() - interval '2 days', valid_until = now() - interval '1 day' WHERE id=$1`, [q.passId]); expect(await result(passCredential(q.passId!, 1), 'food-court')).toBe('expired');
    const other = await world(); const foreign = await person(other); expect(await result(passCredential(foreign.passId!, 1))).toBe('invalid');
  });
  it('limits security staff to assigned checkpoints', async () => {
    const p = await person(w); await db.q('DELETE FROM checkpoint_assignments WHERE user_id=$1 AND checkpoint_id=$2', [w.guard.userId, w.checkpoints['gaming-arena']]);
    await scanIn(guard, passCredential(p.passId!, 1), 'gaming-arena').expect(404);
  });
  it('raises one capacity warning per threshold', async () => {
    await db.q('UPDATE venues SET capacity=10 WHERE id=$1', [w.venues['workshop-lab']]); for (let i = 0; i < 9; i++) await scanIn(guard, passCredential((await person(w)).passId!, 1), 'workshop-lab').expect(200);
    expect((await admin.get('/notifications')).body.data.items.map((n: { title: string }) => n.title)).toEqual(['Capacity warning', 'Venue filling up']);
  });
});
describe('operations', () => {
  it('delivers announcements only to the chosen audience', async () => {
    const p = await api(await person(w)); const club = await api(w.clubs[0]);
    expect((await admin.post('/announcements', { title: 'Stalls', body: 'Close at ten', category: 'general', audience: 'vendor' }).expect(201)).body.data.recipients).toBe(5);
    expect((await p.get('/notifications')).body.data.unread).toBe(0); await club.post('/announcements', { title: 'Nope', body: 'Nope nope', category: 'general', audience: 'everyone' }).expect(403);
  });
  it('keeps incident reports private to staff and their reporter', async () => {
    const a = await api(await person(w)); const b = await api(await person(w)); const { id } = (await a.post('/incidents', { category: 'medical', severity: 'high', location: 'Lawn', description: 'Someone fainted' }).expect(201)).body.data;
    expect((await b.get('/incidents')).body.data).toEqual([]); expect((await guard.get('/incidents')).body.data).toHaveLength(1);
    await admin.patch(`/incidents/${id}`, { status: 'resolved' }).expect(400); await admin.patch(`/incidents/${id}`, { status: 'resolved', resolution: 'Treated on site' }).expect(200); expect((await a.get('/incidents')).body.data[0].status).toBe('resolved');
  });
  it('sends only hints over sockets, and only to authorised rooms', async () => {
    const { startRealtime, stopRealtime } = await import('../../apps/api/src/realtime/io.ts'); const { io } = await import('socket.io-client'); startRealtime(server); const { port } = server.address() as { port: number };
    const open = (c?: Api) => io(`http://127.0.0.1:${port}`, { transports: ['websocket'], reconnection: false, extraHeaders: c ? { cookie: `fest_sid=${c.session.token}` } : {}, auth: { festivalId: w.festivalId } });
    const anon = open(); await expect(new Promise((ok, no) => { anon.on('connect', () => ok(1)); anon.on('connect_error', no); })).rejects.toThrow(/unauthorised/);
    const p = await person(w); const c = await api(p); const [sa, sp] = [open(admin), open(c)]; const got: Record<string, string[]> = { admin: [], attendee: [] };
    sa.on('change', (m) => got.admin.push(JSON.stringify(m))); sp.on('change', (m) => got.attendee.push(JSON.stringify(m))); await Promise.all([sa, sp].map((s) => new Promise((r) => { if (s.connected) r(1); else s.on('connect', () => r(1)); })));
    await scanIn(guard, 'garbage', 'campus').expect(200); await new Promise((r) => setTimeout(r, 200)); expect(got.admin).toEqual(['{"topic":"scans"}']); expect(got.attendee).toEqual([]);
    sa.close(); sp.close(); await stopRealtime(); await listen();
  });
});
