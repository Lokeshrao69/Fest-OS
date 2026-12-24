import type { Role } from '@festos/shared';
import { env } from '../config/env.ts';
import { db, type Db } from '../database/pool.ts';
import { randomToken, sha256 } from './tokens.ts';

export const SESSION_COOKIE = 'fest_sid';
export interface Actor {
  userId: string; sessionId: string; csrfToken: string; name: string; email: string; role: Role;
  festivalId: string; festivalKind: 'production' | 'demo' | 'simulation'; clubIds: string[]; vendorIds: string[];
  ip?: string; requestId?: string;
}
export function cookieValue(header: string | undefined, name: string): string | undefined {
  for (const part of (header ?? '').split(';')) { const i = part.indexOf('='); if (part.slice(0, i).trim() === name) return part.slice(i + 1).trim(); }
}
const isUuid = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);

/**
 * Resolves cookie -> session -> user -> membership in one query. The festival is taken from the request only if the
 * user is a member of it, so ids from another festival can never widen access.
 */
export async function loadActor(token: string | undefined, festivalId?: unknown): Promise<Actor | null> {
  if (!token || token.length > 100) return null;
  const wanted = isUuid(festivalId) ? festivalId : null;
  const r = await db.one(
    `SELECT s.id AS session_id, s.csrf_token, u.id AS user_id, u.full_name AS name, u.email, m.role, m.festival_id, f.kind AS festival_kind,
       ARRAY(SELECT cm.club_id FROM club_members cm JOIN clubs c ON c.id = cm.club_id WHERE cm.user_id = u.id AND c.festival_id = m.festival_id) AS club_ids,
       ARRAY(SELECT vm.vendor_id FROM vendor_members vm JOIN vendors v ON v.id = vm.vendor_id WHERE vm.user_id = u.id AND v.festival_id = m.festival_id) AS vendor_ids
     FROM sessions s JOIN users u ON u.id = s.user_id AND u.status = 'active'
     JOIN festival_memberships m ON m.user_id = u.id JOIN festivals f ON f.id = m.festival_id
     WHERE s.token_hash = $1 AND s.expires_at > now() AND ($2::uuid IS NULL OR m.festival_id = $2)
     ORDER BY (f.kind = 'simulation'), f.created_at LIMIT 1`, [sha256(token), wanted]);
  return (r as Actor | undefined) ?? null;
}
export async function createSession(d: Db, userId: string, meta: { ip?: string; userAgent?: string } = {}) {
  const token = randomToken(); const csrfToken = randomToken();
  const row = await d.one(`INSERT INTO sessions (token_hash, csrf_token, user_id, expires_at, ip, user_agent) VALUES ($1,$2,$3, now() + make_interval(hours => $4), $5, $6) RETURNING id`,
    [sha256(token), csrfToken, userId, env.SESSION_TTL_HOURS, meta.ip ?? null, meta.userAgent?.slice(0, 300) ?? null]);
  return { token, csrfToken, sessionId: row!.id as string };
}
