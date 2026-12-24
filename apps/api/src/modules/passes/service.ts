import { SINGLE_ENTRY_PASSES, SINGLE_ENTRY_ZONES, PASS_ZONES, type PassType, type Role, type Zone } from '@festos/shared';
import { db, withTx, type Db, type Row } from '../../database/pool.ts';
import { passCredential, shortCode } from '../../security/tokens.ts';
import type { Actor } from '../../security/session.ts';
import { conflict, notFound } from '../../utilities/errors.ts';
import { audit } from '../audit/service.ts';
import { emit, rooms } from '../../realtime/io.ts';

export const ROLE_PASS: Record<Role, PassType | null> = { attendee: 'attendee', club: 'organiser', admin: 'organiser', su_president: 'organiser', su_gensec: 'organiser', su_cultsec: 'organiser', vendor: 'vendor', security: 'volunteer', guest: null };

/** Valid from the eve of the festival (or now, for late issue) until the morning after it ends. */
export async function issuePass(d: Db, p: { festivalId: string; userId?: string | null; guestId?: string | null; holderName: string; type: PassType }) {
  return (await d.one(
    `INSERT INTO passes (festival_id, user_id, guest_id, holder_name, pass_type, serial, zones, valid_from, valid_until)
     SELECT f.id, $2, $3, $4, $5, $6, $7, least(now(), (f.starts_on::timestamp - interval '12 hours') AT TIME ZONE f.timezone), greatest(now() + interval '1 hour', (f.ends_on::timestamp + interval '30 hours') AT TIME ZONE f.timezone)
     FROM festivals f WHERE f.id = $1 RETURNING id, serial, credential_version`,
    [p.festivalId, p.userId ?? null, p.guestId ?? null, p.holderName, p.type, `${p.type.slice(0, 3).toUpperCase()}-${shortCode(4)}-${shortCode(4)}`, PASS_ZONES[p.type]]))!;
}
/** Stages this pass has already opened today and cannot open again. */
const USED = `ARRAY(SELECT DISTINCT v.zone FROM admissions a JOIN venues v ON v.id = a.venue_id WHERE a.pass_id = p.id AND NOT a.readmit AND fest_day(a.entered_at, f.timezone) = fest_day(now(), f.timezone)
  AND v.zone IN ('${SINGLE_ENTRY_ZONES.join("','")}') AND p.pass_type IN ('${SINGLE_ENTRY_PASSES.join("','")}'))`;
const SELECT = `SELECT p.id, p.holder_name, p.pass_type, p.serial, p.zones, p.valid_from, p.valid_until, p.credential_version, p.guest_id, p.user_id,
  CASE WHEN p.status = 'revoked' THEN 'revoked' WHEN now() >= p.valid_until THEN 'expired' WHEN now() < p.valid_from THEN 'upcoming' ELSE 'active' END AS status,
  (SELECT v.name FROM admissions a JOIN venues v ON v.id = a.venue_id WHERE a.pass_id = p.id AND a.exited_at IS NULL ORDER BY a.layer DESC LIMIT 1) AS inside,
  ${USED} AS used_today, f.name AS festival_name, f.starts_on, f.ends_on FROM passes p JOIN festivals f ON f.id = p.festival_id`;
/** The QR credential is derived on demand and returned only to the holder, never in admin lists. */
const withCredential = (p: Row) => ({ ...p, credential: p.status === 'revoked' ? null : passCredential(p.id, p.credentialVersion) });

export async function myPass(a: Actor) {
  const p = await db.one(`${SELECT} LEFT JOIN guests g ON g.id = p.guest_id WHERE p.festival_id = $1 AND (p.user_id = $2 OR g.user_id = $2) ORDER BY p.created_at LIMIT 1`, [a.festivalId, a.userId]);
  return p ? withCredential(p) : null;
}
export async function guestPass(guestId: string) {
  const p = await db.one(`${SELECT} WHERE p.guest_id = $1`, [guestId]);
  return p ? withCredential(p) : null;
}
/** `where` is an entry point (inside it now), 'inside' (anywhere on campus), 'left' or 'never' (not arrived). */
export const listPasses = (a: Actor, f: { search?: string; type?: string; where?: string; limit: number; offset: number }) =>
  db.q(`SELECT q.*, s.created_at AS last_scan_at, s.checkpoint AS last_scan_place, s.direction AS last_scan_direction, count(*) OVER () AS total FROM (${SELECT} WHERE p.festival_id = $1) q
      LEFT JOIN LATERAL (SELECT x.created_at, x.direction, c.name AS checkpoint FROM scans x JOIN checkpoints c ON c.id = x.checkpoint_id WHERE x.pass_id = q.id AND x.result IN ('approved','exit_recorded') ORDER BY x.id DESC LIMIT 1) s ON true
    WHERE ($2::text IS NULL OR q.holder_name ILIKE '%' || $2 || '%' OR q.serial ILIKE '%' || $2 || '%') AND ($3::text IS NULL OR q.pass_type = $3)
      AND CASE coalesce($4::text, '') WHEN '' THEN true WHEN 'inside' THEN q.inside IS NOT NULL WHEN 'left' THEN q.inside IS NULL AND s.created_at IS NOT NULL WHEN 'never' THEN s.created_at IS NULL
        ELSE EXISTS (SELECT 1 FROM admissions m JOIN venues v ON v.id = m.venue_id WHERE m.pass_id = q.id AND m.exited_at IS NULL AND v.zone = $4) END
    ORDER BY s.created_at DESC NULLS LAST, q.holder_name, q.id LIMIT $5 OFFSET $6`, [a.festivalId, f.search || null, f.type || null, f.where || null, f.limit, f.offset]);

/** One person's movements between entry points, newest first. */
export async function passScans(a: Actor, id: string) {
  if (!(await db.one('SELECT 1 FROM passes WHERE id = $1 AND festival_id = $2', [id, a.festivalId]))) throw notFound('Pass');
  return db.q('SELECT s.id, s.direction, s.result, s.created_at, c.name AS checkpoint FROM scans s JOIN checkpoints c ON c.id = s.checkpoint_id WHERE s.pass_id = $1 ORDER BY s.id DESC LIMIT 100', [id]);
}
export async function tracker(a: Actor) {
  const [points, totals] = await Promise.all([
    db.q(`SELECT v.id, v.zone, v.name AS venue, v.occupancy, v.capacity, v.admissions_paused, count(s.id) FILTER (WHERE s.result = 'approved') AS entries, count(DISTINCT s.pass_id) FILTER (WHERE s.result = 'approved') AS people,
        count(s.id) FILTER (WHERE s.result NOT IN ('approved','exit_recorded')) AS refused
      FROM venues v LEFT JOIN scans s ON s.venue_id = v.id WHERE v.festival_id = $1 AND v.zone IS NOT NULL GROUP BY v.id ORDER BY array_position(ARRAY['campus','auditorium','lawns','backstage','pit'], v.zone)`, [a.festivalId]),
    db.one(`SELECT (SELECT count(*) FROM passes WHERE festival_id = $1 AND status = 'active') AS passes, (SELECT count(DISTINCT pass_id) FROM admissions WHERE festival_id = $1) AS arrived,
      (SELECT count(DISTINCT pass_id) FROM admissions WHERE festival_id = $1 AND exited_at IS NULL) AS inside`, [a.festivalId]),
  ]);
  return { points, totals };
}
export const setAccess = (a: Actor, id: string, zones: Zone[]) => withTx(async (tx) => {
  const before = await tx.one('SELECT zones, user_id FROM passes WHERE id = $1 AND festival_id = $2 FOR UPDATE', [id, a.festivalId]);
  if (!before) throw notFound('Pass');
  await tx.q('UPDATE passes SET zones = $2 WHERE id = $1', [id, zones]);
  await audit(tx, a, 'pass.access', 'pass', id, { from: before.zones, to: zones });
  tx.afterCommit(() => { emit(rooms.ops(a.festivalId), 'passes'); if (before.userId) emit(rooms.user(before.userId), 'passes'); });
  return { id, zones };
});

/** Lets someone back into a stage they have already used today, once. Also closes a stay they left without scanning out of. */
export const readmit = (a: Actor, id: string, zone: Zone) => withTx(async (tx) => {
  // Same lock order as a scan: the pass, then the venue.
  const p = await tx.one('SELECT user_id FROM passes WHERE id = $1 AND festival_id = $2 FOR UPDATE', [id, a.festivalId]);
  const v = await tx.one('SELECT id FROM venues WHERE festival_id = $1 AND zone = $2 FOR UPDATE', [a.festivalId, zone]);
  if (!p || !v) throw notFound('Pass');
  const closed = await tx.q(`UPDATE admissions SET exited_at = now(), exit_reason = 'transfer' WHERE pass_id = $1 AND venue_id = $2 AND exited_at IS NULL RETURNING id`, [id, v.id]);
  if (closed.length) await tx.q('UPDATE venues SET occupancy = occupancy - 1 WHERE id = $1', [v.id]);
  await tx.q('UPDATE admissions SET readmit = true WHERE pass_id = $1 AND venue_id = $2', [id, v.id]);
  await audit(tx, a, 'pass.readmit', 'pass', id, { zone });
  tx.afterCommit(() => { emit(rooms.ops(a.festivalId), 'passes'); if (closed.length) emit(rooms.everyone(a.festivalId), 'occupancy'); if (p.userId) emit(rooms.user(p.userId), 'passes'); });
  return { id, zone };
});
/** `restore` brings a revoked pass back with the same QR. `regenerate` is only for a stolen code: the old one stops working. */
export const setPass = (a: Actor, id: string, action: 'revoke' | 'restore' | 'regenerate') => withTx(async (tx) => {
  if (action !== 'revoke' && await tx.one(`SELECT 1 FROM passes p JOIN invitations i ON i.guest_id = p.guest_id WHERE p.id = $1 AND p.festival_id = $2 AND i.status <> 'accepted'`, [id, a.festivalId])) throw conflict('INVITATION_CLOSED', 'This guest is no longer invited. Invite them again first.');
  const p = await tx.one(action === 'revoke'
    ? `UPDATE passes SET status = 'revoked' WHERE id = $1 AND festival_id = $2 RETURNING user_id, serial`
    : action === 'restore' ? `UPDATE passes SET status = 'active' WHERE id = $1 AND festival_id = $2 RETURNING user_id, serial`
    : `UPDATE passes SET status = 'active', credential_version = credential_version + 1 WHERE id = $1 AND festival_id = $2 RETURNING user_id, serial`, [id, a.festivalId]);
  if (!p) throw notFound('Pass');
  await audit(tx, a, `pass.${action}`, 'pass', id, { serial: p.serial });
  tx.afterCommit(() => { emit(rooms.ops(a.festivalId), 'passes'); if (p.userId) emit(rooms.user(p.userId), 'passes'); });
  return { id };
});
