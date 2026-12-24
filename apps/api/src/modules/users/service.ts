import { PASS_ZONES, type Role } from '@festos/shared';
import { db, withTx, type Db } from '../../database/pool.ts';
import { hashPassword } from '../../security/passwords.ts';
import type { Actor } from '../../security/session.ts';
import { randomToken, sha256 } from '../../security/tokens.ts';
import { AppError, badRequest, conflict, isPg, notFound } from '../../utilities/errors.ts';
import { audit } from '../audit/service.ts';
import { issuePass, ROLE_PASS } from '../passes/service.ts';
import { disconnectUser } from '../../realtime/io.ts';

export interface NewUser { email: string; passwordHash: string | null; fullName: string; role: Role; festivalId: string; interests?: string[]; clubId?: string | null; vendorId?: string | null; isDemo?: boolean; isSynthetic?: boolean }
/** Creates the user, their membership, and whatever that role needs (wallet, pass, club or stall link). */
export async function createUser(d: Db, u: NewUser): Promise<{ id: string; passId: string | null }> {
  let id: string;
  try {
    id = (await d.one('INSERT INTO users (email, password_hash, full_name, interests, is_demo, is_synthetic) VALUES (lower($1),$2,$3,$4,$5,$6) RETURNING id', [u.email, u.passwordHash, u.fullName, u.interests ?? [], !!u.isDemo, !!u.isSynthetic]))!.id;
  } catch (e) { if (isPg(e, '23505')) throw conflict('EMAIL_TAKEN', 'An account with this email already exists'); throw e; }
  await d.q('INSERT INTO festival_memberships (festival_id, user_id, role) VALUES ($1,$2,$3)', [u.festivalId, id, u.role]);
  return { id, passId: await provisionRole(d, id, u) };
}
async function provisionRole(d: Db, userId: string, u: Pick<NewUser, 'role' | 'festivalId' | 'fullName' | 'clubId' | 'vendorId'>) {
  if (u.role === 'club') {
    if (!u.clubId || !(await d.one('SELECT 1 FROM clubs WHERE id = $1 AND festival_id = $2', [u.clubId, u.festivalId]))) throw badRequest('Choose a club for this account');
    await d.q('INSERT INTO club_members (club_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [u.clubId, userId]);
  }
  if (u.role === 'vendor') {
    if (!u.vendorId || !(await d.one('SELECT 1 FROM vendors WHERE id = $1 AND festival_id = $2', [u.vendorId, u.festivalId]))) throw badRequest('Choose a stall for this account');
    await d.q('INSERT INTO vendor_members (vendor_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [u.vendorId, userId]);
  }
  if (u.role === 'attendee') await d.q(`INSERT INTO ledger_accounts (festival_id, kind, user_id) VALUES ($1,'attendee_wallet',$2) ON CONFLICT DO NOTHING`, [u.festivalId, userId]);
  const type = ROLE_PASS[u.role];
  if (!type) return null;
  const existing = await d.one('SELECT id FROM passes WHERE festival_id = $1 AND user_id = $2 AND guest_id IS NULL', [u.festivalId, userId]);
  if (existing) return existing.id as string;
  return (await issuePass(d, { festivalId: u.festivalId, userId, holderName: u.fullName, type })).id as string;
}

export const listUsers = (a: Actor, f: { search?: string; role?: string; limit: number; offset: number }) => db.q(
  `SELECT u.id, u.full_name, u.email, u.status, u.is_demo, u.created_at, m.role, count(*) OVER () AS total,
     coalesce((SELECT string_agg(c.name, ', ') FROM club_members cm JOIN clubs c ON c.id = cm.club_id WHERE cm.user_id = u.id AND c.festival_id = $1),
              (SELECT string_agg(v.name, ', ') FROM vendor_members vm JOIN vendors v ON v.id = vm.vendor_id WHERE vm.user_id = u.id AND v.festival_id = $1)) AS affiliation
   FROM users u JOIN festival_memberships m ON m.user_id = u.id AND m.festival_id = $1
   WHERE ($2::text IS NULL OR u.full_name ILIKE '%'||$2||'%' OR u.email ILIKE '%'||$2||'%') AND ($3::text IS NULL OR m.role = $3)
   ORDER BY m.role <> 'admin', u.created_at DESC, u.id LIMIT $4 OFFSET $5`, [a.festivalId, f.search || null, f.role || null, f.limit, f.offset]);

export async function adminCreateUser(a: Actor, input: { fullName: string; email: string; password: string; role: Role; clubId?: string | null; vendorId?: string | null }) {
  const passwordHash = await hashPassword(input.password);
  return withTx(async (tx) => {
    const { id } = await createUser(tx, { ...input, passwordHash, festivalId: a.festivalId });
    await audit(tx, a, 'user.create', 'user', id, { role: input.role });
    return { id };
  });
}
export const changeRole = (a: Actor, userId: string, role: Role, link: { clubId?: string | null; vendorId?: string | null }) => withTx(async (tx) => {
  if (userId === a.userId) throw badRequest('You cannot change your own role');
  const m = await tx.one('SELECT m.role, u.full_name FROM festival_memberships m JOIN users u ON u.id = m.user_id WHERE m.festival_id = $1 AND m.user_id = $2 FOR UPDATE OF m', [a.festivalId, userId]);
  if (!m) throw notFound('User');
  await tx.q('UPDATE festival_memberships SET role = $3 WHERE festival_id = $1 AND user_id = $2', [a.festivalId, userId, role]);
  await tx.q('DELETE FROM club_members cm USING clubs c WHERE c.id = cm.club_id AND c.festival_id = $1 AND cm.user_id = $2', [a.festivalId, userId]);
  await tx.q('DELETE FROM vendor_members vm USING vendors v WHERE v.id = vm.vendor_id AND v.festival_id = $1 AND vm.user_id = $2', [a.festivalId, userId]);
  await tx.q('DELETE FROM checkpoint_assignments ca USING checkpoints c WHERE c.id = ca.checkpoint_id AND c.festival_id = $1 AND ca.user_id = $2', [a.festivalId, userId]);
  await provisionRole(tx, userId, { role, festivalId: a.festivalId, fullName: m.fullName, ...link });
  const type = ROLE_PASS[role];
  if (type) await tx.q(`UPDATE passes SET pass_type = $3, zones = $4 WHERE festival_id = $1 AND user_id = $2 AND guest_id IS NULL`, [a.festivalId, userId, type, PASS_ZONES[type]]);
  await tx.q('DELETE FROM sessions WHERE user_id = $1', [userId]); // new privileges need a new session
  await audit(tx, a, 'user.role_change', 'user', userId, { from: m.role, to: role });
  tx.afterCommit(() => disconnectUser(userId));
  return { id: userId };
});
export const setStatus = (a: Actor, userId: string, status: 'active' | 'suspended') => withTx(async (tx) => {
  if (userId === a.userId) throw badRequest('You cannot suspend yourself');
  const u = await tx.one('UPDATE users u SET status = $3 FROM festival_memberships m WHERE u.id = $2 AND m.user_id = u.id AND m.festival_id = $1 RETURNING u.id', [a.festivalId, userId, status]);
  if (!u) throw notFound('User');
  if (status === 'suspended') await tx.q('DELETE FROM sessions WHERE user_id = $1', [userId]);
  await audit(tx, a, status === 'suspended' ? 'user.suspend' : 'user.reactivate', 'user', userId);
  tx.afterCommit(() => { if (status === 'suspended') disconnectUser(userId); });
  return { id: userId };
});
/** There is no email service, so an administrator issues the one-time link and hands it over after checking identity. */
export const issueReset = (a: Actor, userId: string) => withTx(async (tx) => {
  if (!(await tx.one('SELECT 1 FROM festival_memberships WHERE festival_id = $1 AND user_id = $2', [a.festivalId, userId]))) throw notFound('User');
  const token = randomToken();
  await tx.q('DELETE FROM password_resets WHERE user_id = $1', [userId]);
  await tx.q(`INSERT INTO password_resets (token_hash, user_id, issued_by, expires_at) VALUES ($1,$2,$3, now() + interval '30 minutes')`, [sha256(token), userId, a.userId]);
  await audit(tx, a, 'user.reset_issued', 'user', userId);
  return { path: `/reset/${token}`, expiresInMinutes: 30 };
});
export async function completeReset(token: string, password: string) {
  const passwordHash = await hashPassword(password);
  return withTx(async (tx) => {
    const r = await tx.one('UPDATE password_resets SET used_at = now() WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() RETURNING user_id', [sha256(token)]);
    if (!r) throw new AppError(410, 'RESET_INVALID', 'This reset link has expired or was already used');
    await tx.q('UPDATE users SET password_hash = $2 WHERE id = $1', [r.userId, passwordHash]);
    await tx.q('DELETE FROM sessions WHERE user_id = $1', [r.userId]);
    await audit(tx, { userId: r.userId, festivalId: null as unknown as string }, 'user.password_reset', 'user', r.userId);
    tx.afterCommit(() => disconnectUser(r.userId));
    return { ok: true };
  });
}
