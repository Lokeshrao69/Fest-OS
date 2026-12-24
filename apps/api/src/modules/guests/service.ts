import { can, type guestSchema } from '@festos/shared';
import type { z } from 'zod';
import { db, withTx, type Db, type Row, type Tx } from '../../database/pool.ts';
import type { Actor } from '../../security/session.ts';
import { randomToken, sha256 } from '../../security/tokens.ts';
import { AppError, badRequest, conflict, notFound } from '../../utilities/errors.ts';
import { activity, audit } from '../audit/service.ts';
import { clubUsers, notify, usersWith } from '../notifications/service.ts';
import { guestPass, issuePass } from '../passes/service.ts';
import { emit, rooms } from '../../realtime/io.ts';

type GuestInput = z.output<typeof guestSchema>;
const cols = (g: GuestInput) => [g.name, g.category, g.eventId ?? null, g.coordinatorName, g.coordinatorPhone, g.arrivalAt ?? null, g.arrivalDetails, g.departureAt ?? null, g.departureDetails, g.accommodation, g.transport, g.reportingAt ?? null, g.reportingPlace, g.specialRequirements, g.internalNotes];
const changed = (tx: Tx, a: Pick<Actor, 'festivalId'>, clubId: string | null) => tx.afterCommit(() => emit([rooms.ops(a.festivalId), ...(clubId ? [rooms.club(clubId)] : [])], 'guests'));

export const listGuests = (a: Actor, f: { limit: number; offset: number }) => db.q(
  `SELECT g.*, i.status AS invitation_status, i.invited_at, i.responded_at, i.response_note, e.title AS event, e.start_time AS event_start, v.name AS venue, c.name AS club, p.id AS pass_id, p.status AS pass_status, p.serial,
     (SELECT min(entered_at) FROM admissions x WHERE x.pass_id = p.id) AS arrived_at, count(*) OVER () AS total
   FROM guests g JOIN invitations i ON i.guest_id = g.id LEFT JOIN events e ON e.id = g.event_id LEFT JOIN venues v ON v.id = e.venue_id LEFT JOIN clubs c ON c.id = g.club_id LEFT JOIN passes p ON p.guest_id = g.id
   WHERE g.festival_id = $1 AND ($2 OR g.club_id = ANY($3)) ORDER BY g.created_at DESC, g.id LIMIT $4 OFFSET $5`, [a.festivalId, can(a.role, 'programme'), a.clubIds, f.limit, f.offset]);
async function lock(tx: Tx, a: Actor, id: string): Promise<Row> {
  const g = await tx.one('SELECT g.*, i.status AS invitation_status FROM guests g JOIN invitations i ON i.guest_id = g.id WHERE g.id = $1 AND g.festival_id = $2 FOR UPDATE', [id, a.festivalId]);
  if (!g || (!can(a.role, 'programme') && !a.clubIds.includes(g.clubId))) throw notFound('Guest');
  return g;
}
async function checkEvent(d: Db, a: Actor, eventId?: string | null) {
  if (!eventId) return;
  const e = await d.one('SELECT club_id FROM events WHERE id = $1 AND festival_id = $2', [eventId, a.festivalId]);
  if (!e || (!can(a.role, 'programme') && !a.clubIds.includes(e.clubId))) throw badRequest('Choose one of your own events');
}
export const createGuest = (a: Actor, g: GuestInput) => withTx(async (tx) => {
  await checkEvent(tx, a, g.eventId);
  const clubId = a.role === 'club' ? a.clubIds[0] : null;
  const r = (await tx.one(`INSERT INTO guests (festival_id, club_id, created_by, name, category, event_id, coordinator_name, coordinator_phone, arrival_at, arrival_details, departure_at, departure_details, accommodation, transport, reporting_at, reporting_place, special_requirements, internal_notes)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING id`, [a.festivalId, clubId, a.userId, ...cols(g)]))!;
  await tx.q('INSERT INTO invitations (guest_id) VALUES ($1)', [r.id]);
  await audit(tx, a, 'guest.create', 'guest', r.id, { category: g.category });
  changed(tx, a, clubId);
  return { id: r.id as string };
});
export const updateGuest = (a: Actor, id: string, g: GuestInput) => withTx(async (tx) => {
  const old = await lock(tx, a, id); await checkEvent(tx, a, g.eventId);
  await tx.q(`UPDATE guests SET name=$2, category=$3, event_id=$4, coordinator_name=$5, coordinator_phone=$6, arrival_at=$7, arrival_details=$8, departure_at=$9, departure_details=$10, accommodation=$11, transport=$12, reporting_at=$13, reporting_place=$14, special_requirements=$15, internal_notes=$16 WHERE id=$1`, [id, ...cols(g)]);
  if (old.userId) await notify(tx, a.festivalId, [old.userId], { kind: 'guest', title: 'Your itinerary was updated', body: 'Check the latest reporting time, transport and stay details.', link: '/guest' });
  await audit(tx, a, 'guest.update', 'guest', id);
  changed(tx, a, old.clubId);
  return { id };
});
/** Returns the link once. Only its hash is stored, so issuing again replaces (and disables) the previous link. */
export const invite = (a: Actor, id: string) => withTx(async (tx) => {
  const g = await lock(tx, a, id);
  if (g.invitationStatus === 'accepted') throw conflict('INVALID_STATE', 'This guest has already accepted');
  const token = randomToken();
  await tx.q(`UPDATE invitations i SET status='invited', token_hash=$2, invited_at=now(), responded_at=NULL, response_note='', expires_at=greatest(now() + interval '7 days', (f.ends_on + 2)::timestamptz) FROM festivals f WHERE i.guest_id=$1 AND f.id=$3`, [id, sha256(token), a.festivalId]);
  await audit(tx, a, 'guest.invite', 'guest', id);
  changed(tx, a, g.clubId);
  return { path: `/invite/${token}`, delivery: 'manual' as const };
});
export const cancelInvite = (a: Actor, id: string) => withTx(async (tx) => {
  const g = await lock(tx, a, id);
  await tx.q(`UPDATE invitations SET status='cancelled', token_hash=NULL WHERE guest_id=$1`, [id]);
  await tx.q(`UPDATE passes SET status='revoked' WHERE guest_id=$1`, [id]);
  await audit(tx, a, 'guest.cancel', 'guest', id);
  changed(tx, a, g.clubId);
  return { id };
});

const VIEW = `SELECT g.id, g.name, g.category, g.coordinator_name, g.coordinator_phone, g.arrival_at, g.arrival_details, g.departure_at, g.departure_details, g.accommodation, g.transport, g.reporting_at, g.reporting_place, g.special_requirements,
    i.status AS invitation_status, i.expires_at < now() AS lapsed, e.title AS event, e.description AS event_description, e.start_time AS event_start, e.end_time AS event_end, v.name AS venue, v.location AS venue_location, v.map_node, c.name AS club,
    f.name AS festival_name, f.tagline, f.starts_on, f.ends_on, f.timezone, g.festival_id, g.club_id
  FROM guests g JOIN invitations i ON i.guest_id = g.id JOIN festivals f ON f.id = g.festival_id LEFT JOIN events e ON e.id = g.event_id LEFT JOIN venues v ON v.id = e.venue_id LEFT JOIN clubs c ON c.id = g.club_id`;
async function present(g: Row) { const { festivalId: _f, clubId: _c, lapsed: _l, ...rest } = g; return { ...rest, pass: g.invitationStatus === 'accepted' ? await guestPass(g.id) : null }; }
export async function viewByToken(token: string) {
  const g = await db.one(`${VIEW} WHERE i.token_hash = $1`, [sha256(token)]);
  if (!g || g.lapsed) throw new AppError(410, 'INVITE_INVALID', 'This invitation link is no longer valid. Ask your coordinator for a new one.');
  return present(g);
}
export async function myGuest(a: Actor) {
  const g = await db.one(`${VIEW} WHERE g.user_id = $1 AND g.festival_id = $2 ORDER BY g.created_at LIMIT 1`, [a.userId, a.festivalId]);
  if (!g) throw notFound('Guest profile');
  return present(g);
}
async function respond(tx: Tx, where: string, arg: string, accept: boolean, note: string) {
  const g = await tx.one(`${VIEW} WHERE ${where} FOR UPDATE OF i`, [arg]);
  if (!g || g.lapsed) throw new AppError(410, 'INVITE_INVALID', 'This invitation is no longer valid. Ask your coordinator for a new one.');
  const target = accept ? 'accepted' : 'declined';
  if (g.invitationStatus === target) return g.id as string; // repeated click
  if (g.invitationStatus !== 'invited') throw conflict('INVALID_STATE', `This invitation is already ${g.invitationStatus}. Contact your coordinator to change it.`);
  await tx.q('UPDATE invitations SET status=$2, responded_at=now(), response_note=$3 WHERE guest_id=$1', [g.id, target, note]);
  if (accept) await issuePass(tx, { festivalId: g.festivalId, guestId: g.id, holderName: g.name, type: g.category });
  await audit(tx, { userId: null, festivalId: g.festivalId }, `guest.${target}`, 'guest', g.id);
  await activity(tx, g.festivalId, 'guest', `${g.name} ${target} the invitation`, accept ? 'good' : 'warn');
  const staff = g.clubId ? await clubUsers(tx, g.clubId) : await usersWith(tx, g.festivalId, 'programme');
  await notify(tx, g.festivalId, staff, { kind: 'guest', title: `Invitation ${target}`, body: g.name, link: g.clubId ? '/club/guests' : '/admin/guests' });
  changed(tx, { festivalId: g.festivalId }, g.clubId);
  tx.afterCommit(() => emit(rooms.ops(g.festivalId), 'overview'));
  return g.id as string;
}
export async function respondByToken(token: string, accept: boolean, note: string) { await withTx((tx) => respond(tx, 'i.token_hash = $1', sha256(token) as unknown as string, accept, note)); return viewByToken(token); }
export async function respondAsUser(a: Actor, accept: boolean, note: string) { await withTx((tx) => respond(tx, 'g.user_id = $1', a.userId, accept, note)); return myGuest(a); }
