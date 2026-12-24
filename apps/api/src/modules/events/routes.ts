import { Router } from 'express';
import { z } from 'zod';
import { can, eventSchema, findConflicts, route, suggestItinerary, type PlanEvent } from '@festos/shared';
import { db, withTx, type Row } from '../../database/pool.ts';
import { allow, h, idParam, me, parse } from '../../middleware/http.ts';
import { badRequest, conflict, isPg, notFound } from '../../utilities/errors.ts';
import type { Actor } from '../../security/session.ts';
import { audit } from '../audit/service.ts';
import { eventAudience } from '../bookings/service.ts';
import { notify } from '../notifications/service.ts';
import { emit, rooms } from '../../realtime/io.ts';

/** Public columns only: safe for anonymous visitors and for the offline cache. */
export const PUBLIC_EVENTS = `SELECT e.id, e.title, e.description, e.category, e.performer, e.start_time, e.end_time, e.requires_registration, e.capacity, e.registered_count, e.featured, e.status,
  c.name AS club, v.id AS venue_id, v.name AS venue, v.map_node, v.zone, v.occupancy, v.capacity AS venue_capacity, v.admissions_paused, v.accessible FROM events e JOIN venues v ON v.id = e.venue_id LEFT JOIN clubs c ON c.id = e.club_id`;

export const eventRoutes = Router();
eventRoutes.get('/', h((req) => {
  const a = me(req);
  return db.q(`${PUBLIC_EVENTS.replace('SELECT', `SELECT e.club_id, e.booking_id, EXISTS (SELECT 1 FROM event_registrations r WHERE r.event_id = e.id AND r.user_id = $2) AS registered, EXISTS (SELECT 1 FROM event_favourites r WHERE r.event_id = e.id AND r.user_id = $2) AS favourite, EXISTS (SELECT 1 FROM itinerary_items r WHERE r.event_id = e.id AND r.user_id = $2) AS planned,`)}
    WHERE e.festival_id = $1 AND (NOT $3 OR e.club_id = ANY($4)) ORDER BY e.start_time, e.id LIMIT 500`, [a.festivalId, a.userId, a.role === 'club' && req.query.mine === '1', a.clubIds]);
}));

async function inFestival(a: Actor, id: string) {
  const e = await db.one('SELECT * FROM events WHERE id = $1 AND festival_id = $2', [id, a.festivalId]);
  if (!e) throw notFound('Event');
  return e;
}
eventRoutes.post('/:id/register', allow('attendee'), h((req) => {
  const a = me(req); const id = idParam(req);
  return withTx(async (tx) => {
    const e = await tx.one('SELECT * FROM events WHERE id = $1 AND festival_id = $2 FOR UPDATE', [id, a.festivalId]);
    if (!e) throw notFound('Event');
    if (e.status !== 'scheduled' || new Date(e.endTime) < new Date()) throw conflict('EVENT_CLOSED', 'Registration for this event is closed');
    const added = await tx.one('INSERT INTO event_registrations (event_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING event_id', [id, a.userId]);
    if (added) {
      if (e.capacity !== null && e.registeredCount >= e.capacity) throw conflict('EVENT_FULL', 'All seats are taken');
      await tx.q('UPDATE events SET registered_count = registered_count + 1 WHERE id = $1', [id]);
      await tx.q('INSERT INTO itinerary_items (event_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [id, a.userId]);
      tx.afterCommit(() => emit(rooms.everyone(a.festivalId), 'events'));
    }
    return { registered: true };
  });
}));
eventRoutes.delete('/:id/register', allow('attendee'), h((req) => {
  const a = me(req); const id = idParam(req);
  return withTx(async (tx) => {
    await tx.q('SELECT 1 FROM events WHERE id = $1 AND festival_id = $2 FOR UPDATE', [id, a.festivalId]);
    const gone = await tx.one('DELETE FROM event_registrations WHERE event_id = $1 AND user_id = $2 RETURNING event_id', [id, a.userId]);
    if (gone) { await tx.q('UPDATE events SET registered_count = registered_count - 1 WHERE id = $1', [id]); tx.afterCommit(() => emit(rooms.everyone(a.festivalId), 'events')); }
    return { registered: false };
  });
}));
for (const [path, table] of [['favourite', 'event_favourites'], ['plan', 'itinerary_items']] as const) {
  eventRoutes.put(`/:id/${path}`, allow('attendee'), h(async (req) => { const a = me(req); const e = await inFestival(a, idParam(req)); await db.q(`INSERT INTO ${table} (event_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [e.id, a.userId]); return { on: true }; }));
  eventRoutes.delete(`/:id/${path}`, allow('attendee'), h(async (req) => { const a = me(req); await db.q(`DELETE FROM ${table} WHERE event_id = $1 AND user_id = $2`, [idParam(req), a.userId]); return { on: false }; }));
}

const walkMinutes = (x: string | null, y: string | null) => (x && y ? route(x, y)?.minutes ?? 5 : 5);
const toPlan = (e: Row): PlanEvent => ({
  id: e.id, title: e.title, category: e.category, start: +new Date(e.startTime), end: +new Date(e.endTime), venueNode: e.mapNode, featured: e.featured, requiresRegistration: e.requiresRegistration,
  seatsLeft: e.capacity === null ? null : e.capacity - e.registeredCount, popularity: e.popularity, venueLoadPct: e.zone ? (e.occupancy / e.venueCapacity) * 100 : 50 /* not counted, so neither busy nor quiet */,
});
eventRoutes.get('/itinerary', allow('attendee'), h(async (req) => {
  const a = me(req);
  const u = await db.one('SELECT u.interests, f.timezone FROM users u, festivals f WHERE u.id = $1 AND f.id = $2', [a.userId, a.festivalId]);
  const all = await db.q(`${PUBLIC_EVENTS.replace('SELECT', `SELECT (SELECT count(*) FROM event_favourites x WHERE x.event_id = e.id) + e.registered_count AS popularity, EXISTS (SELECT 1 FROM itinerary_items r WHERE r.event_id = e.id AND r.user_id = $2) AS planned, EXISTS (SELECT 1 FROM event_registrations r WHERE r.event_id = e.id AND r.user_id = $2) AS registered,`)} WHERE e.festival_id = $1 AND e.status = 'scheduled' ORDER BY e.start_time`, [a.festivalId, a.userId]);
  const byId = new Map(all.map((e) => [e.id, e]));
  const mine = all.filter((e) => e.planned);
  const picks = suggestItinerary(all.map(toPlan), { interests: u!.interests, committed: mine.map(toPlan), now: Date.now(), walk: walkMinutes, dayOf: (ms) => new Date(ms).toLocaleDateString('en-CA', { timeZone: u!.timezone }) });
  const legs = mine.slice(1).map((e, i) => { const prev = mine[i]; const r = prev.mapNode && e.mapNode ? route(prev.mapNode, e.mapNode) : null; return { from: prev.id, to: e.id, minutes: r?.minutes ?? null, metres: r?.metres ?? null, gapMinutes: Math.round((+new Date(e.startTime) - +new Date(prev.endTime)) / 60_000) }; });
  return { items: mine, legs, conflicts: findConflicts(mine.map((e) => ({ id: e.id, start: +new Date(e.startTime), end: +new Date(e.endTime) }))), suggestions: picks.map((p) => ({ ...p, event: byId.get(p.eventId) })) };
}));

/** Clubs publish only inside their own approved booking. Administrators may place an event anywhere in the festival. */
async function checkPlacement(a: Actor, p: z.output<typeof eventSchema>) {
  const v = await db.one('SELECT capacity FROM venues WHERE id = $1 AND festival_id = $2', [p.venueId, a.festivalId]);
  if (!v) throw notFound('Venue');
  if (p.capacity && p.capacity > v.capacity) throw conflict('OVER_CAPACITY', `The venue holds ${v.capacity} people`);
  if (can(a.role, 'programme') && !p.bookingId) return null;
  if (!p.bookingId) throw badRequest('Choose one of your approved bookings');
  const b = await db.one(`SELECT * FROM bookings WHERE id = $1 AND festival_id = $2 AND status = 'approved'`, [p.bookingId, a.festivalId]);
  if (!b || (!can(a.role, 'programme') && !a.clubIds.includes(b.clubId))) throw conflict('NO_BOOKING', 'That booking is not approved for your club');
  if (b.venueId !== p.venueId || Date.parse(p.startTime) < +new Date(b.startTime) || Date.parse(p.endTime) > +new Date(b.endTime)) throw conflict('OUTSIDE_BOOKING', 'The event must stay within the approved venue and time');
  return b.clubId as string;
}
eventRoutes.post('/', allow('club', 'programme'), h(async (req) => {
  const a = me(req); const p = parse(eventSchema, req.body); const clubId = await checkPlacement(a, p);
  return withTx(async (tx) => {
    const e = await tx.one(`INSERT INTO events (festival_id, club_id, booking_id, venue_id, title, description, category, performer, start_time, end_time, requires_registration, capacity) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
      [a.festivalId, clubId, p.bookingId ?? null, p.venueId, p.title, p.description, p.category, p.performer || null, p.startTime, p.endTime, p.requiresRegistration, p.capacity ?? null]);
    await audit(tx, a, 'event.create', 'event', e!.id, { title: p.title });
    tx.afterCommit(() => emit(rooms.everyone(a.festivalId), 'events'));
    return e;
  });
}, 201));
async function owned(a: Actor, id: string) { const e = await inFestival(a, id); if (!can(a.role, 'programme') && !a.clubIds.includes(e.clubId)) throw notFound('Event'); return e; }
eventRoutes.put('/:id', allow('club', 'programme'), h(async (req) => {
  const a = me(req); const id = idParam(req); const p = parse(eventSchema, req.body); const old = await owned(a, id);
  if (old.status === 'cancelled') throw conflict('INVALID_STATE', 'A cancelled event cannot be edited');
  await checkPlacement(a, p);
  return withTx(async (tx) => {
    try {
      await tx.q(`UPDATE events SET booking_id=$2, venue_id=$3, title=$4, description=$5, category=$6, performer=$7, start_time=$8, end_time=$9, requires_registration=$10, capacity=$11 WHERE id=$1`, [id, p.bookingId ?? null, p.venueId, p.title, p.description, p.category, p.performer || null, p.startTime, p.endTime, p.requiresRegistration, p.capacity ?? null]);
    } catch (e) { if (isPg(e, '23514', 'registrations_within_capacity')) throw conflict('OVER_CAPACITY', 'More people are already registered than that'); throw e; }
    if (+new Date(old.startTime) !== Date.parse(p.startTime) || old.venueId !== p.venueId) await notify(tx, a.festivalId, await eventAudience(tx, id), { kind: 'schedule', title: 'Schedule change', body: `${p.title} has a new time or venue`, link: `/app/events/${id}` });
    await audit(tx, a, 'event.update', 'event', id);
    tx.afterCommit(() => emit(rooms.everyone(a.festivalId), 'events'));
    return { id };
  });
}));
eventRoutes.post('/:id/cancel', allow('club', 'programme'), h(async (req) => {
  const a = me(req); const id = idParam(req); const e = await owned(a, id);
  return withTx(async (tx) => {
    await tx.q(`UPDATE events SET status='cancelled' WHERE id=$1`, [id]);
    await notify(tx, a.festivalId, await eventAudience(tx, id), { kind: 'schedule', title: 'Event cancelled', body: e.title, link: `/app/events/${id}` });
    await audit(tx, a, 'event.cancel', 'event', id);
    tx.afterCommit(() => emit(rooms.everyone(a.festivalId), 'events'));
    return { id };
  });
}));
/** Sends one reminder per itinerary item, 30 minutes ahead. reminded_at makes it safe to run repeatedly. */
export const sendReminders = () => withTx(async (tx) => {
  const due = await tx.q(`UPDATE itinerary_items i SET reminded_at = now() FROM events e WHERE e.id = i.event_id AND i.reminded_at IS NULL AND e.status = 'scheduled' AND e.start_time BETWEEN now() AND now() + interval '30 minutes' RETURNING i.user_id, e.id, e.title, e.festival_id`);
  for (const d of due) await notify(tx, d.festivalId, [d.userId], { kind: 'reminder', title: 'Starting soon', body: d.title, link: `/app/events/${d.id}` });
});
