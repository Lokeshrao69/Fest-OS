import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { api, bookingBody, closeAll, db, listen, tally, world, type Api } from './helpers.ts';
import type { World } from '../../apps/api/src/modules/simulation/world.ts';

let w: World; let club: Api; let rival: Api; let admin: Api;
beforeAll(listen); afterAll(closeAll);
beforeEach(async () => { w = await world(); club = await api(w.clubs[0]); rival = await api(w.clubs[1]); admin = await api(w.operator); });
const create = async (c: Api, start: number, hours: number, o = {}) => (await c.post('/bookings', bookingBody(w, start, hours, o)).expect(201)).body.data.id as string;

describe('booking workflow', () => {
  it('goes from request to approval, notifies the club and blocks the calendar', async () => {
    const id = await create(club, 10, 2);
    await admin.post(`/bookings/${id}/approve`).expect(200);
    expect((await club.get(`/bookings/${id}`)).body.data).toMatchObject({ status: 'approved' });
    expect((await club.get('/notifications')).body.data.items[0].title).toBe('Booking approved');
    const b = bookingBody(w, 0, 24); const busy = (await rival.get(`/venues/${w.venues['lecture-hall-101']}/availability?from=${b.startTime}&to=${b.endTime}`).expect(200)).body.data;
    expect(busy).toHaveLength(1);
    const seen = (await rival.get(`/venues/schedule?from=${b.startTime}&to=${b.endTime}`)).body.data.bookings; expect(seen[0].title).toBe('Reserved');
  });
  it('rejects with a reason and a suggestion', async () => {
    const id = await create(club, 10, 2); const alt = bookingBody(w, 14, 2);
    await admin.post(`/bookings/${id}/reject`, {}).expect(400);
    await admin.post(`/bookings/${id}/reject`, { reason: 'Exam next door', suggestedVenueId: w.venues['seminar-hall-a'], suggestedStart: alt.startTime, suggestedEnd: alt.endTime }).expect(200);
    const b = (await club.get(`/bookings/${id}`)).body.data; expect(b).toMatchObject({ status: 'rejected', decisionReason: 'Exam next door', suggestedVenue: 'Seminar Hall A' });
    await club.post(`/bookings/${id}/apply-alternative`, { venueId: w.venues['seminar-hall-a'], startTime: alt.startTime, endTime: alt.endTime }).expect(200);
    expect((await club.get(`/bookings/${id}`)).body.data).toMatchObject({ status: 'pending', venue: 'Seminar Hall A' });
  });
  it('validates capacity, interval and past dates on the server', async () => {
    expect((await club.post('/bookings', bookingBody(w, 10, 2, { headcount: 5000 })).expect(409)).body.error.code).toBe('OVER_CAPACITY');
    await club.post('/bookings', bookingBody(w, 10, -1)).expect(400);
    await club.post('/bookings', bookingBody(w, 10, 1, { startTime: '2020-01-01T10:00:00Z', endTime: '2020-01-01T11:00:00Z' })).expect(400);
  });
  it('hides one club from another and blocks invalid transitions', async () => {
    const id = await create(club, 10, 2);
    await rival.get(`/bookings/${id}`).expect(404); await rival.post(`/bookings/${id}/cancel`).expect(404); await rival.put(`/bookings/${id}`, bookingBody(w, 12, 2)).expect(404);
    await club.post(`/bookings/${id}/approve`).expect(403);
    await club.post(`/bookings/${id}/cancel`).expect(200); expect((await admin.post(`/bookings/${id}/approve`).expect(409)).body.error.code).toBe('INVALID_STATE');
  });
});
describe('conflict prevention in PostgreSQL', () => {
  it('refuses an overlapping approval and offers alternatives', async () => {
    const a = await create(club, 10, 2); const b = await create(rival, 11, 2);
    await admin.post(`/bookings/${a}/approve`).expect(200);
    const r = await admin.post(`/bookings/${b}/approve`).expect(409);
    expect(r.body.error.code).toBe('BOOKING_CONFLICT'); expect(r.body.error.details.alternatives.length).toBeGreaterThan(0);
    expect((await rival.get(`/bookings/${b}`)).body.data.status).toBe('pending');
  });
  it('allows back-to-back reservations once buffers are respected', async () => {
    // Lecture Hall 101 keeps 10 minutes either side, so 10:00-11:00 blocks 09:50-11:10.
    const a = await create(club, 10, 1); const touching = await create(rival, 11 + 20 / 60, 1); const tooClose = await create(rival, 11, 0.2);
    await admin.post(`/bookings/${a}/approve`).expect(200); await admin.post(`/bookings/${touching}/approve`).expect(200); await admin.post(`/bookings/${tooClose}/approve`).expect(409);
  });
  it('allows exactly one of two simultaneous conflicting approvals', async () => {
    for (let round = 0; round < 5; round++) {
      const ids = [await create(club, 20 + round * 4, 2), await create(rival, 21 + round * 4, 2)];
      const rs = await Promise.all(ids.map((id) => admin.post(`/bookings/${id}/approve`)));
      expect(tally(rs)).toEqual({ 200: 1, BOOKING_CONFLICT: 1 });
      expect((await db.one(`SELECT count(*) AS n FROM bookings WHERE id=ANY($1) AND status='approved'`, [ids]))!.n).toBe(1);
    }
  });
  it('allows exactly one of ten', async () => {
    const ids = []; for (let i = 0; i < 10; i++) ids.push(await create(i % 2 ? club : rival, 10 + i * 0.1, 2));
    const t = performance.now();
    expect(tally(await Promise.all(ids.map((id) => admin.post(`/bookings/${id}/approve`))))).toEqual({ 200: 1, BOOKING_CONFLICT: 9 });
    expect(performance.now() - t).toBeLessThan(5000); // regression: this used to be settled by the deadlock detector, seconds per loser
  });
  it('holds even when the application is bypassed', async () => {
    const [a, b] = [await create(club, 10, 2), await create(rival, 11, 2)]; await db.q(`UPDATE bookings SET status='approved' WHERE id=$1`, [a]);
    await expect(db.q(`UPDATE bookings SET status='approved' WHERE id=$1`, [b])).rejects.toMatchObject({ code: '23P01', constraint: 'prevent_overlapping_approved_bookings' });
  });
  it('respects maintenance in both directions, including races', async () => {
    const venue = w.venues['lecture-hall-101']; const slot = bookingBody(w, 10, 3); const window = { startTime: slot.startTime, endTime: slot.endTime, reason: 'Rewiring' };
    const id = await create(club, 11, 1); const [m, b] = await Promise.all([admin.post(`/venues/${venue}/maintenance`, window), admin.post(`/bookings/${id}/approve`)]);
    expect([m.status, b.status].sort()).toEqual(expect.arrayContaining([409])); expect([m.status, b.status].filter((s) => s < 300)).toHaveLength(1);
  });
  it('frees the slot after cancellation', async () => {
    const a = await create(club, 10, 2); const b = await create(rival, 10, 2);
    await admin.post(`/bookings/${a}/approve`).expect(200); await club.post(`/bookings/${a}/cancel`).expect(200); await admin.post(`/bookings/${b}/approve`).expect(200);
  });
});
describe('events', () => {
  it('can only be published inside the club\'s own approved booking', async () => {
    const id = await create(club, 10, 3); const b = bookingBody(w, 10, 3); const ev = { title: 'My event', description: '', category: 'Technology', venueId: b.venueId, bookingId: id, startTime: b.startTime, endTime: b.endTime, requiresRegistration: true, capacity: 2 };
    await club.post('/events', ev).expect(409); await admin.post(`/bookings/${id}/approve`).expect(200);
    await rival.post('/events', ev).expect(409); await club.post('/events', { ...ev, endTime: bookingBody(w, 10, 5).endTime }).expect(409);
    const e = (await club.post('/events', ev).expect(201)).body.data.id; await rival.post(`/events/${e}/cancel`).expect(404);
    const { person } = await import('./helpers.ts'); const people = await Promise.all(Array.from({ length: 6 }, async () => api(await person(w))));
    expect(tally(await Promise.all(people.map((p) => p.post(`/events/${e}/register`))))).toEqual({ 200: 2, EVENT_FULL: 4 });
  });
});
