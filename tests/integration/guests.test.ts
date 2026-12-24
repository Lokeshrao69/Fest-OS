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
    const rs = await Promise.all(Array.from({ length: 10 }, () => scanIn(guard, cred, 'main-auditorium'))); const results = rs.map((r) => r.body.data.result).sort();
    expect(results.filter((r) => r === 'approved')).toHaveLength(1); expect(results.filter((r) => r === 'already_inside')).toHaveLength(9); expect(await occupancy('main-auditorium')).toBe(1);
  });
  it('never exceeds capacity when many people arrive together', async () => {
    await db.q('UPDATE venues SET capacity=5 WHERE id=$1', [w.venues['library-lawns']]); const people = await Promise.all(Array.from({ length: 12 }, () => person(w)));
    const rs = await Promise.all(people.map((p) => scanIn(guard, passCredential(p.passId!, 1), 'library-lawns')));
    expect(rs.filter((r) => r.body.data.result === 'approved')).toHaveLength(5); expect(rs.filter((r) => r.body.data.result === 'at_capacity')).toHaveLength(7); expect(await occupancy('library-lawns')).toBe(5);
  });
  it('tracks exits, transfers and cumulative visits separately', async () => {
    const p = await person(w); const c = passCredential(p.passId!, 1); const r = async (x: ReturnType<typeof scanIn>) => (await x).body.data.result;
    expect(await r(scanOut(guard, c, 'main-auditorium'))).toBe('not_inside');
    expect(await r(scanIn(guard, c, 'campus'))).toBe('approved'); expect(await r(scanIn(guard, c, 'main-auditorium'))).toBe('approved'); expect(await r(scanIn(guard, c, 'library-lawns'))).toBe('approved');
    expect([await occupancy('campus'), await occupancy('main-auditorium'), await occupancy('library-lawns')]).toEqual([1, 0, 1]);
    expect(await r(scanOut(guard, c, 'campus'))).toBe('exit_recorded'); expect([await occupancy('campus'), await occupancy('library-lawns')]).toEqual([0, 0]);
    const o = (await admin.get('/admin/occupancy')).body.data; for (const v of o) expect(v.occupancy).toBe(v.counted); expect(o.find((v: { name: string }) => v.name === 'Main Auditorium').visits).toBe(1);
  });
  it('opens each stage once a day for an audience pass, and staff can allow one more entry', async () => {
    const p = await person(w); const c = passCredential(p.passId!, 1); const mine = await api(p); const go = async (venue: string, scan = scanIn) => (await scan(guard, c, venue)).body.data.result; const id = p.passId!;
    expect(await go('library-lawns')).toBe('approved'); expect(await go('library-lawns', scanOut)).toBe('exit_recorded'); expect(await go('library-lawns')).toBe('already_used'); expect(await occupancy('library-lawns')).toBe(0);
    expect(await go('main-auditorium')).toBe('approved'); expect(await go('library-lawns')).toBe('already_used'); expect(await occupancy('main-auditorium')).toBe(1); // a refusal does not move them
    expect((await mine.get('/passes/me')).body.data.usedToday.sort()).toEqual(['auditorium', 'lawns']);
    expect(await go('campus')).toBe('approved'); await go('campus', scanOut); expect(await go('campus')).toBe('approved'); // the gate can be used again
    for (const x of [guard, mine, await api(w.clubs[0])]) await x.post(`/passes/${id}/readmit`, { zone: 'lawns' }).expect(403);
    await admin.post(`/passes/${id}/readmit`, { zone: 'lawns' }).expect(200); expect(await go('library-lawns')).toBe('approved'); await go('library-lawns', scanOut); expect(await go('library-lawns')).toBe('already_used');
    await db.q(`UPDATE admissions SET entered_at = entered_at - interval '1 day', exited_at = exited_at - interval '1 day' WHERE pass_id=$1`, [id]); expect(await go('library-lawns')).toBe('approved');
  });
  it('lets a counted person back in after staff allow it, and keeps the head count right', async () => {
    const p = await person(w); const c = passCredential(p.passId!, 1); await scanIn(guard, c, 'main-auditorium'); expect((await scanIn(guard, c, 'main-auditorium')).body.data.result).toBe('already_inside');
    await admin.post(`/passes/${p.passId}/readmit`, { zone: 'auditorium' }).expect(200); expect(await occupancy('main-auditorium')).toBe(0);
    const rs = await Promise.all(Array.from({ length: 6 }, () => scanIn(guard, c, 'main-auditorium'))); expect(rs.filter((r) => r.body.data.result === 'approved')).toHaveLength(1); expect(await occupancy('main-auditorium')).toBe(1);
  });
  it('lets people return from the pit to the lawns, and working passes come and go', async () => {
    const p = await person(w); const c = passCredential(p.passId!, 1); await admin.put(`/passes/${p.passId}/access`, { zones: ['campus', 'lawns', 'pit'] }).expect(200); const go = async (cred: string, v: string) => (await scanIn(guard, cred, v)).body.data.result;
    expect([await go(c, 'library-lawns'), await go(c, 'pit'), await go(c, 'library-lawns'), await go(c, 'pit')]).toEqual(['approved', 'approved', 'approved', 'already_used']);
    const crew = passCredential((await person(w, 'su_cultsec')).passId!, 1); for (let i = 0; i < 2; i++) { expect(await go(crew, 'library-lawns')).toBe('approved'); await scanOut(guard, crew, 'library-lawns'); }
  });
  it('restores a revoked pass with the same QR, but not for a cancelled guest', async () => {
    const p = await person(w); const c = passCredential(p.passId!, 1); await admin.post(`/passes/${p.passId}/revoke`).expect(200); expect((await scanIn(guard, c, 'campus')).body.data.result).toBe('revoked');
    await admin.post(`/passes/${p.passId}/restore`).expect(200); expect((await scanIn(guard, c, 'campus')).body.data.result).toBe('approved');
    const { id } = (await admin.post('/guests', guest())).body.data; const token = (await admin.post(`/guests/${id}/invitations`)).body.data.path.split('/').pop(); await pub('post', `${token}/accept`).expect(200); await admin.post(`/guests/${id}/cancel`).expect(200);
    const pass = (await db.one('SELECT id FROM passes WHERE guest_id=$1', [id]))!.id; await admin.post(`/passes/${pass}/restore`).expect(409); await admin.post(`/passes/${pass}/regenerate`).expect(409);
  });
  it('explains every refusal', async () => {
    const p = await person(w); const c = passCredential(p.passId!, 1); const result = async (cred: string, v = 'main-auditorium') => (await scanIn(guard, cred, v)).body.data.result;
    expect(await result(c.slice(0, -2) + 'xx')).toBe('invalid'); expect(await result('hello world')).toBe('invalid'); expect(await result(c, 'backstage')).toBe('wrong_zone');
    await admin.post(`/venues/${w.venues['main-auditorium']}/admissions`, { paused: true }).expect(200); expect(await result(c)).toBe('paused');
    await admin.post(`/passes/${p.passId}/regenerate`).expect(200); expect(await result(c, 'library-lawns')).toBe('revoked'); expect(await result(passCredential(p.passId!, 2), 'library-lawns')).toBe('approved');
    await admin.post(`/passes/${p.passId}/revoke`).expect(200); expect(await result(passCredential(p.passId!, 2))).toBe('revoked');
    const q = await person(w); await db.q(`UPDATE passes SET valid_from = now() - interval '2 days', valid_until = now() - interval '1 day' WHERE id=$1`, [q.passId]); expect(await result(passCredential(q.passId!, 1), 'library-lawns')).toBe('expired');
    const other = await world(); const foreign = await person(other); expect(await result(passCredential(foreign.passId!, 1))).toBe('invalid');
  });
  it('has exactly five entry points, and none at other venues', async () => {
    expect((await guard.get('/checkpoints').expect(200)).body.data.map((c: { name: string }) => c.name).sort()).toEqual(['Artist Backstage', 'Auditorium', 'Library Lawns', 'Main Gate', 'Pit']);
    const v = (await admin.post('/venues', { name: 'New Room', description: '', location: '', area: 'north', category: 'seminar', capacity: 10, hasProjector: false, hasAudio: false, hasMics: false, hasStage: false, accessible: false, accessibilityNotes: '', isIndoor: true, status: 'available', setupMinutes: 0, cleanupMinutes: 0 }).expect(201)).body.data;
    expect((await db.one('SELECT count(*) AS n FROM checkpoints WHERE venue_id=$1', [v.id]))!.n).toBe(0);
  });
  it('opens an area for one person without a new code, and closes it again', async () => {
    const p = await person(w); const other = await person(w); const c = passCredential(p.passId!, 1); const pit = async (cred: string) => (await scanIn(guard, cred, 'pit')).body.data;
    expect(await pit(c)).toMatchObject({ result: 'wrong_zone', access: ['campus', 'auditorium', 'lawns'] });
    await admin.put(`/passes/${p.passId}/access`, { zones: ['pit', 'campus'] }).expect(200); expect((await pit(c)).result).toBe('approved'); expect((await pit(passCredential(other.passId!, 1))).result).toBe('wrong_zone');
    expect((await scanIn(guard, c, 'library-lawns')).body.data.result).toBe('wrong_zone');
    await admin.put(`/passes/${p.passId}/access`, { zones: ['campus'] }).expect(200); expect((await scanOut(guard, c, 'pit')).body.data.result).toBe('exit_recorded'); expect((await pit(c)).result).toBe('wrong_zone');
    await admin.put(`/passes/${p.passId}/access`, { zones: ['pit'] }).expect(400); await admin.put(`/passes/${p.passId}/access`, { zones: ['campus', 'roof'] }).expect(400);
    const mine = await api(p); expect((await mine.get('/passes/me')).body.data.zones).toEqual(['campus']);
  });
  it('tracks where people are, for administrators of that festival only', async () => {
    const [a, b, c] = await Promise.all([person(w), person(w), person(w)]); for (const p of [a, b]) await scanIn(guard, passCredential(p.passId!, 1), 'campus'); await scanIn(guard, passCredential(a.passId!, 1), 'library-lawns'); await scanOut(guard, passCredential(b.passId!, 1), 'campus');
    const t = (await admin.get('/passes/tracker').expect(200)).body.data; expect(t.totals).toMatchObject({ arrived: 2, inside: 1 }); expect(t.points.map((x: { zone: string; occupancy: number; entries: number }) => [x.zone, x.occupancy, x.entries])).toEqual([['campus', 1, 2], ['auditorium', 0, 0], ['lawns', 1, 1], ['backstage', 0, 0], ['pit', 0, 0]]);
    const ids = async (where: string) => (await admin.get(`/passes?type=attendee&where=${where}`).expect(200)).body.data.map((x: { id: string }) => x.id); expect(await ids('lawns')).toEqual([a.passId]); expect(await ids('inside')).toEqual([a.passId]); expect(await ids('left')).toEqual([b.passId]); expect(await ids('never')).toEqual([c.passId]);
    expect((await admin.get(`/passes/${a.passId}/scans`).expect(200)).body.data.map((s: { checkpoint: string }) => s.checkpoint)).toEqual(['Library Lawns', 'Main Gate']);
    for (const x of [guard, await api(w.clubs[0]), await api(a)]) { await x.get('/passes/tracker').expect(403); await x.get(`/passes/${a.passId}/scans`).expect(403); await x.put(`/passes/${a.passId}/access`, { zones: ['campus', 'pit'] }).expect(403); }
    const rival = await api((await world()).operator); await rival.get(`/passes/${a.passId}/scans`).expect(404); await rival.put(`/passes/${a.passId}/access`, { zones: ['campus'] }).expect(404);
  });
  it('limits security staff to assigned checkpoints', async () => {
    const p = await person(w); await db.q('DELETE FROM checkpoint_assignments WHERE user_id=$1 AND checkpoint_id=$2', [w.guard.userId, w.checkpoints['main-auditorium']]);
    await scanIn(guard, passCredential(p.passId!, 1), 'main-auditorium').expect(404);
  });
  it('raises one capacity warning per threshold', async () => {
    await db.q('UPDATE venues SET capacity=10 WHERE id=$1', [w.venues['library-lawns']]); for (let i = 0; i < 9; i++) await scanIn(guard, passCredential((await person(w)).passId!, 1), 'library-lawns').expect(200);
    expect((await admin.get('/notifications')).body.data.items.map((n: { title: string }) => n.title)).toEqual(['Capacity warning', 'Venue filling up']);
  });
});
describe('operations', () => {
  it('lets the admin and clubs set BST, shows it to every role, and drops it after 12 hours', async () => {
    const p = await api(await person(w)); const club = await api(w.clubs[0]); const vendor = await api(w.stalls[0].actor); const bst = async (c: Api) => (await c.get('/bst').expect(200)).body.data;
    expect((await bst(p)).minutes).toBeNull(); await club.put('/bst', { minutes: 40 }).expect(200);
    for (const c of [p, club, vendor, guard, admin]) expect(await bst(c)).toMatchObject({ minutes: 40, setBy: expect.stringContaining('(sim)') });
    for (const c of [p, vendor, guard]) await c.put('/bst', { minutes: 0 }).expect(403);
    for (const minutes of [-5, 601, 1.5, '10']) await admin.put('/bst', { minutes }).expect(400);
    await admin.put('/bst', { minutes: 0 }).expect(200); expect(await bst(p)).toMatchObject({ minutes: 0, setBy: 'Administrator' });
    expect((await (await api((await world()).operator)).get('/bst')).body.data.minutes).toBeNull(); // another festival is unaffected
    await db.q(`UPDATE festivals SET bst_set_at = now() - interval '13 hours' WHERE id=$1`, [w.festivalId]); expect((await bst(p)).minutes).toBeNull();
  });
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
