import { PASS_ZONES, type PassType, type Role } from '@festos/shared';
import { db, withTx, type Db, type Row } from '../../database/pool.ts';
import { passCredential, shortCode } from '../../security/tokens.ts';
import type { Actor } from '../../security/session.ts';
import { notFound } from '../../utilities/errors.ts';
import { audit } from '../audit/service.ts';
import { emit, rooms } from '../../realtime/io.ts';

export const ROLE_PASS: Record<Role, PassType | null> = { attendee: 'attendee', club: 'organiser', admin: 'organiser', vendor: 'vendor', security: 'volunteer', guest: null };

/** Valid from the eve of the festival (or now, for late issue) until the morning after it ends. */
export async function issuePass(d: Db, p: { festivalId: string; userId?: string | null; guestId?: string | null; holderName: string; type: PassType }) {
  return (await d.one(
    `INSERT INTO passes (festival_id, user_id, guest_id, holder_name, pass_type, serial, zones, valid_from, valid_until)
     SELECT f.id, $2, $3, $4, $5, $6, $7, least(now(), (f.starts_on::timestamp - interval '12 hours') AT TIME ZONE f.timezone), greatest(now() + interval '1 hour', (f.ends_on::timestamp + interval '30 hours') AT TIME ZONE f.timezone)
     FROM festivals f WHERE f.id = $1 RETURNING id, serial, credential_version`,
    [p.festivalId, p.userId ?? null, p.guestId ?? null, p.holderName, p.type, `${p.type.slice(0, 3).toUpperCase()}-${shortCode(4)}-${shortCode(4)}`, PASS_ZONES[p.type]]))!;
}
const SELECT = `SELECT p.id, p.holder_name, p.pass_type, p.serial, p.zones, p.valid_from, p.valid_until, p.credential_version, p.guest_id, p.user_id,
  CASE WHEN p.status = 'revoked' THEN 'revoked' WHEN now() >= p.valid_until THEN 'expired' WHEN now() < p.valid_from THEN 'upcoming' ELSE 'active' END AS status,
  (SELECT v.name FROM admissions a JOIN venues v ON v.id = a.venue_id WHERE a.pass_id = p.id AND a.exited_at IS NULL ORDER BY a.layer DESC LIMIT 1) AS inside,
  f.name AS festival_name, f.starts_on, f.ends_on FROM passes p JOIN festivals f ON f.id = p.festival_id`;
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
export const listPasses = (a: Actor, f: { search?: string; type?: string; limit: number; offset: number }) =>
  db.q(`${SELECT} WHERE p.festival_id = $1 AND ($2::text IS NULL OR p.holder_name ILIKE '%' || $2 || '%' OR p.serial ILIKE '%' || $2 || '%') AND ($3::text IS NULL OR p.pass_type = $3) ORDER BY p.created_at DESC, p.id LIMIT $4 OFFSET $5`,
    [a.festivalId, f.search || null, f.type || null, f.limit, f.offset]);

export const setPass = (a: Actor, id: string, action: 'revoke' | 'regenerate') => withTx(async (tx) => {
  const p = await tx.one(action === 'revoke'
    ? `UPDATE passes SET status = 'revoked' WHERE id = $1 AND festival_id = $2 RETURNING user_id, serial`
    : `UPDATE passes SET status = 'active', credential_version = credential_version + 1 WHERE id = $1 AND festival_id = $2 RETURNING user_id, serial`, [id, a.festivalId]);
  if (!p) throw notFound('Pass');
  await audit(tx, a, `pass.${action}`, 'pass', id, { serial: p.serial });
  tx.afterCommit(() => { emit(rooms.ops(a.festivalId), 'passes'); if (p.userId) emit(rooms.user(p.userId), 'passes'); });
  return { id };
});
