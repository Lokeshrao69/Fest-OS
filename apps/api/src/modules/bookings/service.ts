import { can, missingFacilities, recommendVenues, type bookingSchema, type recommendSchema, type rejectSchema, type VenueCandidate, type VenueNeed } from '@festos/shared';
import type { z } from 'zod';
import { db, withTx, type Db, type Row, type Tx } from '../../database/pool.ts';
import type { Actor } from '../../security/session.ts';
import { badRequest, conflict, forbidden, isPg, notFound } from '../../utilities/errors.ts';
import { activity, audit } from '../audit/service.ts';
import { clubUsers, notify, usersWith } from '../notifications/service.ts';
import { emit, rooms } from '../../realtime/io.ts';

type BookingInput = z.output<typeof bookingSchema>;
type Need = z.output<typeof recommendSchema>;

/** Loads venues with their reserved periods and hands them to the pure scoring function in @festos/shared. */
export async function recommend(d: Db, festivalId: string, n: Need) {
  const start = Date.parse(n.startTime); const end = Date.parse(n.endTime);
  const venues = await d.q(
    `SELECT v.*, coalesce((SELECT json_agg(json_build_object('from', extract(epoch FROM lower(h.period)) * 1000, 'until', extract(epoch FROM upper(h.period)) * 1000)) FROM venue_holds h
       WHERE h.venue_id = v.id AND h.booking_id IS DISTINCT FROM $4 AND h.period && tstzrange($2::timestamptz - interval '9 hours', $3::timestamptz + interval '9 hours')), '[]') AS busy
     FROM venues v WHERE v.festival_id = $1 AND v.bookable AND v.status = 'available'`, [festivalId, n.startTime, n.endTime, n.excludeBookingId ?? null]);
  const preferred = venues.find((v) => v.id === n.preferredVenueId) ?? (n.preferredVenueId ? await d.one('SELECT id, area FROM venues WHERE id = $1 AND festival_id = $2', [n.preferredVenueId, festivalId]) : null);
  const need: VenueNeed = { ...n, start, end, preferred: preferred ? { id: preferred.id, area: preferred.area } : null, now: Date.now() };
  return recommendVenues(venues as unknown as VenueCandidate[], need);
}
const needOf = (b: Row): Need => ({ preferredVenueId: b.venueId, category: b.category, startTime: new Date(b.startTime).toISOString(), endTime: new Date(b.endTime).toISOString(), headcount: b.headcount,
  needsProjector: b.needsProjector, needsAudio: b.needsAudio, needsMics: b.needsMics, needsStage: b.needsStage, needsAccessible: b.needsAccessible, excludeBookingId: b.id });
const history = (d: Db, bookingId: string, actorId: string | null, action: string, note = '') => d.q('INSERT INTO booking_history (booking_id, actor_id, action, note) VALUES ($1,$2,$3,$4)', [bookingId, actorId, action, note]);
const changed = (tx: Tx, a: Pick<Actor, 'festivalId'>, clubId: string) => tx.afterCommit(() => { emit([rooms.ops(a.festivalId), rooms.club(clubId)], 'bookings'); emit(rooms.everyone(a.festivalId), 'venues'); });

/** Locks the row and hides other clubs' bookings behind a 404. */
async function lock(tx: Tx, a: Actor, id: string): Promise<Row> {
  const b = await tx.one('SELECT * FROM bookings WHERE id = $1 AND festival_id = $2 FOR UPDATE', [id, a.festivalId]);
  if (!b || (!can(a.role, 'bookings') && !a.clubIds.includes(b.clubId))) throw notFound('Booking');
  return b;
}
async function checkVenue(d: Db, a: Pick<Actor, 'festivalId'>, venueId: string, headcount: number) {
  const v = await d.one('SELECT * FROM venues WHERE id = $1 AND festival_id = $2', [venueId, a.festivalId]);
  if (!v) throw notFound('Venue');
  if (!v.bookable || v.status !== 'available') throw conflict('VENUE_UNAVAILABLE', `${v.name} is not available for booking`);
  if (headcount > v.capacity) throw conflict('OVER_CAPACITY', `${v.name} holds ${v.capacity} people, but ${headcount} are expected`);
  return v;
}
/**
 * Queues schedule changes for one venue. This is for speed, not safety: without it, simultaneous conflicting writes wait on
 * each other inside the exclusion constraint until PostgreSQL's one-second deadlock detector steps in. The constraint
 * remains the guarantee. An advisory lock is used so that check-ins, which lock the venue row, are not held up.
 */
export const lockSchedule = (tx: Tx, venueId: string) => tx.q(`SELECT pg_advisory_xact_lock(hashtextextended('schedule:' || $1, 0))`, [venueId]);
/** Requests keep at least the venue's own setup and cleanup buffers. */
const values = (b: BookingInput, v: Row) => [b.venueId, b.title, b.purpose, b.category, b.startTime, b.endTime, b.headcount, b.needsProjector, b.needsAudio, b.needsMics, b.needsStage, b.needsAccessible, b.equipmentNotes, b.notes, Math.max(b.setupMinutes, v.setupMinutes), Math.max(b.cleanupMinutes, v.cleanupMinutes), b.asDraft ? 'draft' : 'pending'];

export const createBooking = (a: Actor, input: BookingInput) => withTx(async (tx) => {
  const clubId = a.clubIds[0];
  if (!clubId) throw forbidden('Only club accounts can request venues');
  if (Date.parse(input.startTime) < Date.now()) throw badRequest('Start time is in the past');
  const v = await checkVenue(tx, a, input.venueId, input.headcount);
  const b = (await tx.one(`INSERT INTO bookings (festival_id, club_id, requested_by, venue_id, title, purpose, category, start_time, end_time, headcount, needs_projector, needs_audio, needs_mics, needs_stage, needs_accessible, equipment_notes, notes, setup_minutes, cleanup_minutes, status)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) RETURNING id, status`, [a.festivalId, clubId, a.userId, ...values(input, v)]))!;
  await history(tx, b.id, a.userId, input.asDraft ? 'drafted' : 'submitted');
  if (!input.asDraft) await announceRequest(tx, a, b.id, input.title, v.name);
  changed(tx, a, clubId);
  return b as { id: string; status: string };
});
async function announceRequest(tx: Tx, a: Actor, id: string, title: string, venue: string) {
  await activity(tx, a.festivalId, 'booking', `${venue} requested for "${title}"`);
  await notify(tx, a.festivalId, await usersWith(tx, a.festivalId, 'bookings'), { kind: 'booking', title: 'New booking request', body: `${title} at ${venue}`, link: `/admin/bookings/${id}` });
}
export const updateBooking = (a: Actor, id: string, input: BookingInput) => withTx(async (tx) => {
  const b = await lock(tx, a, id);
  if (!a.clubIds.includes(b.clubId)) throw forbidden();
  if (!['draft', 'pending', 'rejected'].includes(b.status)) throw conflict('INVALID_STATE', `A ${b.status} booking cannot be edited`);
  if (Date.parse(input.startTime) < Date.now()) throw badRequest('Start time is in the past');
  const v = await checkVenue(tx, a, input.venueId, input.headcount);
  await tx.q(`UPDATE bookings SET venue_id=$2, title=$3, purpose=$4, category=$5, start_time=$6, end_time=$7, headcount=$8, needs_projector=$9, needs_audio=$10, needs_mics=$11, needs_stage=$12, needs_accessible=$13, equipment_notes=$14, notes=$15, setup_minutes=$16, cleanup_minutes=$17, status=$18,
    decision_reason=NULL, decided_by=NULL, decided_at=NULL, suggested_venue_id=NULL, suggested_start=NULL, suggested_end=NULL WHERE id=$1`, [id, ...values(input, v)]);
  await history(tx, id, a.userId, input.asDraft ? 'draft saved' : b.status === 'pending' ? 'edited' : 'submitted');
  if (!input.asDraft && b.status !== 'pending') await announceRequest(tx, a, id, input.title, v.name);
  changed(tx, a, b.clubId);
  return { id, status: input.asDraft ? 'draft' : 'pending' };
});

/**
 * Approval deliberately does not look for conflicts first: that check would be a race. It just tries to approve, and
 * PostgreSQL's exclusion constraints reject the transaction if any approved booking or maintenance overlaps.
 */
export async function approveBooking(a: Actor, id: string) {
  try {
    return await withTx(async (tx) => {
      const b = await lock(tx, a, id);
      if (b.status !== 'pending') throw conflict('INVALID_STATE', `This booking is already ${b.status}`);
      const v = await checkVenue(tx, a, b.venueId, b.headcount);
      await lockSchedule(tx, b.venueId);
      await tx.q(`UPDATE bookings SET status = 'approved', decided_by = $2, decided_at = now(), decision_reason = NULL WHERE id = $1`, [id, a.userId]);
      await history(tx, id, a.userId, 'approved');
      await audit(tx, a, 'booking.approve', 'booking', id, { venue: v.name });
      await activity(tx, a.festivalId, 'booking', `${v.name} confirmed for "${b.title}"`, 'good');
      await notify(tx, a.festivalId, await clubUsers(tx, b.clubId), { kind: 'booking', title: 'Booking approved', body: `${b.title} at ${v.name}`, link: `/club/bookings/${id}` });
      changed(tx, a, b.clubId);
      return { id, status: 'approved' };
    });
  } catch (e) {
    if (!isPg(e, '23P01')) throw e;
    const b = (await db.one('SELECT * FROM bookings WHERE id = $1', [id]))!;
    await audit(db, a, 'booking.conflict_blocked', 'booking', id, { constraint: e.constraint });
    throw conflict('BOOKING_CONFLICT', 'Another approved booking or maintenance window already holds this venue at that time', { alternatives: await recommend(db, a.festivalId, needOf(b)) });
  }
}
export const rejectBooking = (a: Actor, id: string, r: z.output<typeof rejectSchema>) => withTx(async (tx) => {
  const b = await lock(tx, a, id);
  if (b.status !== 'pending') throw conflict('INVALID_STATE', `This booking is already ${b.status}`);
  if (r.suggestedVenueId && !(await tx.one('SELECT 1 FROM venues WHERE id = $1 AND festival_id = $2', [r.suggestedVenueId, a.festivalId]))) throw notFound('Suggested venue');
  await tx.q(`UPDATE bookings SET status='rejected', decision_reason=$2, decided_by=$3, decided_at=now(), suggested_venue_id=$4, suggested_start=$5, suggested_end=$6 WHERE id=$1`, [id, r.reason, a.userId, r.suggestedVenueId ?? null, r.suggestedStart ?? null, r.suggestedEnd ?? null]);
  await history(tx, id, a.userId, 'rejected', r.reason);
  await audit(tx, a, 'booking.reject', 'booking', id, { reason: r.reason });
  await activity(tx, a.festivalId, 'booking', `Request "${b.title}" declined`, 'warn');
  await notify(tx, a.festivalId, await clubUsers(tx, b.clubId), { kind: 'booking', title: r.suggestedVenueId ? 'Booking declined, alternative suggested' : 'Booking declined', body: `${b.title}: ${r.reason}`, link: `/club/bookings/${id}` });
  changed(tx, a, b.clubId);
  return { id, status: 'rejected' };
});
export const cancelBooking = (a: Actor, id: string) => withTx(async (tx) => {
  const b = await lock(tx, a, id);
  if (!['draft', 'pending', 'approved'].includes(b.status)) throw conflict('INVALID_STATE', `A ${b.status} booking cannot be cancelled`);
  await tx.q(`UPDATE bookings SET status='cancelled' WHERE id=$1`, [id]);
  await history(tx, id, a.userId, 'cancelled');
  const ev = await tx.one(`UPDATE events SET status='cancelled' WHERE booking_id=$1 AND status='scheduled' RETURNING id, title`, [id]);
  if (ev) await notify(tx, a.festivalId, await eventAudience(tx, ev.id), { kind: 'schedule', title: 'Event cancelled', body: ev.title, link: `/app/events/${ev.id}` });
  await audit(tx, a, 'booking.cancel', 'booking', id);
  changed(tx, a, b.clubId);
  if (ev) tx.afterCommit(() => emit(rooms.everyone(a.festivalId), 'events'));
  return { id, status: 'cancelled' };
});
/** Moves the request to another venue or time and resubmits it. It still needs approval. */
export const applyAlternative = (a: Actor, id: string, alt: { venueId: string; startTime: string; endTime: string }) => withTx(async (tx) => {
  const b = await lock(tx, a, id);
  if (!a.clubIds.includes(b.clubId)) throw forbidden();
  if (!['draft', 'pending', 'rejected'].includes(b.status)) throw conflict('INVALID_STATE', `A ${b.status} booking cannot be moved`);
  if (Date.parse(alt.startTime) < Date.now()) throw badRequest('Start time is in the past');
  const v = await checkVenue(tx, a, alt.venueId, b.headcount);
  await tx.q(`UPDATE bookings SET venue_id=$2, start_time=$3, end_time=$4, setup_minutes=$5, cleanup_minutes=$6, status='pending', decision_reason=NULL, decided_by=NULL, decided_at=NULL, suggested_venue_id=NULL, suggested_start=NULL, suggested_end=NULL WHERE id=$1`, [id, alt.venueId, alt.startTime, alt.endTime, v.setupMinutes, v.cleanupMinutes]);
  await history(tx, id, a.userId, 'moved', `Now requesting ${v.name}`);
  if (b.status !== 'pending') await announceRequest(tx, a, id, b.title, v.name);
  changed(tx, a, b.clubId);
  return { id, status: 'pending' };
});
export const eventAudience = async (d: Db, eventId: string) => (await d.q('SELECT user_id FROM event_registrations WHERE event_id = $1 UNION SELECT user_id FROM itinerary_items WHERE event_id = $1', [eventId])).map((r) => r.userId as string);

const LIST = `SELECT b.*, v.name AS venue, v.capacity AS venue_capacity, c.name AS club, sv.name AS suggested_venue, count(*) OVER () AS total
  FROM bookings b JOIN venues v ON v.id = b.venue_id JOIN clubs c ON c.id = b.club_id LEFT JOIN venues sv ON sv.id = b.suggested_venue_id`;
export const listBookings = (a: Actor, f: { status?: string; limit: number; offset: number }) =>
  db.q(`${LIST} WHERE b.festival_id = $1 AND ($2 OR b.club_id = ANY($3)) AND (b.status <> 'draft' OR b.club_id = ANY($3)) AND ($4::text IS NULL OR b.status = $4) ORDER BY (b.status = 'pending') DESC, b.created_at DESC, b.id LIMIT $5 OFFSET $6`,
    [a.festivalId, can(a.role, 'bookings'), a.clubIds, f.status || null, f.limit, f.offset]);
export async function getBooking(a: Actor, id: string) {
  const b = await db.one(`${LIST} WHERE b.id = $1 AND b.festival_id = $2`, [id, a.festivalId]);
  if (!b || (!can(a.role, 'bookings') && !a.clubIds.includes(b.clubId))) throw notFound('Booking');
  const v = (await db.one('SELECT * FROM venues WHERE id = $1', [b.venueId]))!;
  const open = ['pending', 'draft', 'rejected'].includes(b.status);
  const conflicts = open ? await db.q(
    `SELECT lower(h.period) AS "from", upper(h.period) AS "until", CASE WHEN h.maintenance_id IS NOT NULL THEN 'Maintenance: ' || m.reason WHEN $4 THEN ob.title || ' (' || oc.name || ')' ELSE 'Reserved' END AS label
     FROM venue_holds h LEFT JOIN venue_maintenance m ON m.id = h.maintenance_id LEFT JOIN bookings ob ON ob.id = h.booking_id LEFT JOIN clubs oc ON oc.id = ob.club_id
     WHERE h.venue_id = $1 AND h.period && tstzrange($2, $3, '[)')`, [b.venueId, b.blockedFrom, b.blockedUntil, can(a.role, 'bookings')]) : [];
  const competing = can(a.role, 'bookings') && b.status === 'pending' ? await db.q(`SELECT b2.id, b2.title, c.name AS club, b2.start_time, b2.end_time FROM bookings b2 JOIN clubs c ON c.id = b2.club_id WHERE b2.venue_id = $1 AND b2.id <> $4 AND b2.status = 'pending' AND tstzrange(b2.blocked_from, b2.blocked_until) && tstzrange($2,$3)`, [b.venueId, b.blockedFrom, b.blockedUntil, id]) : [];
  return {
    ...b, conflicts, competing, missing: missingFacilities(v as unknown as VenueCandidate, b as unknown as VenueNeed), overCapacity: b.headcount > v.capacity,
    history: await db.q('SELECT h.action, h.note, h.created_at, u.full_name AS actor FROM booking_history h LEFT JOIN users u ON u.id = h.actor_id WHERE h.booking_id = $1 ORDER BY h.id', [id]),
    alternatives: open && (conflicts.length || b.status === 'rejected') ? await recommend(db, a.festivalId, needOf(b)) : [],
    eventId: (await db.one('SELECT id FROM events WHERE booking_id = $1', [id]))?.id ?? null,
  };
}
export async function completeFinished() {
  const done = await db.q(`UPDATE bookings SET status = 'completed' WHERE status = 'approved' AND end_time < now() RETURNING festival_id`);
  for (const f of new Set(done.map((d) => d.festivalId as string))) emit(rooms.ops(f), 'bookings');
}
