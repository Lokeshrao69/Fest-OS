import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { loginSchema, passwordSchema, profileSchema, registerSchema, type Role } from '@festos/shared';
import { env } from '../../config/env.ts';
import { db, withTx, type Tx } from '../../database/pool.ts';
import { checkPassword, hashPassword } from '../../security/passwords.ts';
import { cookieValue, createSession, loadActor, SESSION_COOKIE } from '../../security/session.ts';
import { sha256 } from '../../security/tokens.ts';
import { AppError, conflict } from '../../utilities/errors.ts';
import { h, loginIpLimiter, loginLimiter, me, parse, registerLimiter } from '../../middleware/http.ts';
import { activity, audit } from '../audit/service.ts';
import { notify, roleUsers } from '../notifications/service.ts';
import { completeReset, createUser } from '../users/service.ts';
import { disconnectSession, emit, rooms } from '../../realtime/io.ts';

export const authRoutes = Router();
const cookie = { httpOnly: true, sameSite: 'lax' as const, secure: env.COOKIE_SECURE, path: '/' };
async function signIn(tx: Tx, req: Request, res: Response, userId: string) {
  const old = cookieValue(req.headers.cookie, SESSION_COOKIE); // rotate: a pre-login cookie never survives login
  if (old) await tx.q('DELETE FROM sessions WHERE token_hash = $1', [sha256(old)]);
  const s = await createSession(tx, userId, { ip: req.ip, userAgent: req.get('user-agent') });
  tx.afterCommit(() => res.cookie(SESSION_COOKIE, s.token, { ...cookie, maxAge: env.SESSION_TTL_HOURS * 3_600_000 }));
  return s;
}
async function profile(userId: string, festivalId?: string) {
  return db.one(`SELECT u.id, u.full_name, u.email, u.interests, u.budget_paise, u.is_demo, m.role, row_to_json(f) AS festival,
      (SELECT json_agg(json_build_object('id', c.id, 'name', c.name)) FROM club_members cm JOIN clubs c ON c.id = cm.club_id WHERE cm.user_id = u.id AND c.festival_id = f.id) AS clubs,
      (SELECT json_agg(json_build_object('id', v.id, 'name', v.name, 'stallCode', v.stall_code)) FROM vendor_members vm JOIN vendors v ON v.id = vm.vendor_id WHERE vm.user_id = u.id AND v.festival_id = f.id) AS vendors
    FROM users u JOIN festival_memberships m ON m.user_id = u.id
    JOIN (SELECT id, slug, name, tagline, kind, starts_on AS "startsOn", ends_on AS "endsOn", timezone, amber_pct AS "amberPct", red_pct AS "redPct", token_ttl_seconds AS "tokenTtlSeconds", registration_open AS "registrationOpen", created_at FROM festivals) f ON f.id = m.festival_id
    WHERE u.id = $1 AND ($2::uuid IS NULL OR f.id = $2) ORDER BY (f.kind = 'simulation'), f.created_at LIMIT 1`, [userId, festivalId ?? null]);
}

authRoutes.post('/register', registerLimiter, h(async (req, res) => {
  const input = parse(registerSchema, req.body); // role is not part of the schema: public sign-up is always an attendee
  const passwordHash = await hashPassword(input.password);
  const r = await withTx(async (tx) => {
    const f = await tx.one(`SELECT id, registration_open FROM festivals WHERE kind <> 'simulation' ORDER BY created_at LIMIT 1`);
    if (!f?.registrationOpen) throw conflict('REGISTRATION_CLOSED', 'Registration is closed for this festival');
    const { id } = await createUser(tx, { ...input, passwordHash, role: 'attendee', festivalId: f.id });
    await activity(tx, f.id, 'registration', 'New attendee registered');
    const s = await signIn(tx, req, res, id);
    tx.afterCommit(() => emit(rooms.ops(f.id), 'overview'));
    return { id, csrfToken: s.csrfToken };
  });
  return { user: await profile(r.id), csrfToken: r.csrfToken };
}, 201));

authRoutes.post('/login', loginIpLimiter, loginLimiter, h(async (req, res) => {
  const input = parse(loginSchema, req.body);
  const u = await db.one('SELECT id, password_hash, status, is_demo FROM users WHERE lower(email) = lower($1)', [input.email]);
  const ok = await checkPassword(u?.passwordHash, input.password);
  if (!u || !ok || (u.isDemo && !env.DEMO_MODE)) {
    if (u) await audit(db, { userId: u.id, festivalId: (await db.one('SELECT festival_id FROM festival_memberships WHERE user_id = $1 LIMIT 1', [u.id]))?.festivalId ?? null, ip: req.ip, requestId: req.id }, 'auth.login_failed', 'user', u.id);
    throw new AppError(401, 'BAD_CREDENTIALS', 'Email or password is incorrect');
  }
  if (u.status === 'suspended') throw new AppError(403, 'SUSPENDED', 'This account is suspended. Contact the festival office.');
  const s = await withTx((tx) => signIn(tx, req, res, u.id));
  return { user: await profile(u.id), csrfToken: s.csrfToken };
}));
authRoutes.post('/logout', h(async (req, res) => {
  const a = req.actor;
  if (a) { await db.q('DELETE FROM sessions WHERE id = $1', [a.sessionId]); disconnectSession(a.sessionId); }
  res.clearCookie(SESSION_COOKIE, cookie);
}));
authRoutes.get('/me', h(async (req) => req.actor ? { user: await profile(req.actor.userId, req.actor.festivalId), csrfToken: req.actor.csrfToken } : null));
authRoutes.patch('/me', h(async (req) => {
  const a = me(req); const p = parse(profileSchema, req.body);
  await db.q('UPDATE users SET full_name = $2, interests = $3, budget_paise = $4 WHERE id = $1', [a.userId, p.fullName, p.interests, p.budgetPaise]);
  return profile(a.userId, a.festivalId);
}));
authRoutes.post('/me/password', loginLimiter, h(async (req, res) => {
  const a = me(req); const p = parse(z.object({ current: z.string().max(128), next: passwordSchema }), req.body);
  const u = await db.one('SELECT password_hash, is_demo FROM users WHERE id = $1', [a.userId]);
  if (u?.isDemo) throw conflict('DEMO_ACCOUNT', 'Shared demo accounts keep their password');
  if (!(await checkPassword(u?.passwordHash, p.current))) throw new AppError(401, 'BAD_CREDENTIALS', 'Current password is incorrect');
  const passwordHash = await hashPassword(p.next);
  return withTx(async (tx) => {
    await tx.q('UPDATE users SET password_hash = $2 WHERE id = $1', [a.userId, passwordHash]);
    await tx.q('DELETE FROM sessions WHERE user_id = $1', [a.userId]);
    await audit(tx, a, 'user.password_change', 'user', a.userId);
    return { csrfToken: (await signIn(tx, req, res, a.userId)).csrfToken };
  });
}));
/** Always answers the same way, so it cannot be used to discover accounts. Administrators see the request. */
authRoutes.post('/password-reset/request', registerLimiter, h(async (req) => {
  const { email } = parse(z.object({ email: z.email().max(160) }), req.body);
  const u = await db.one(`SELECT u.id, u.full_name, m.festival_id FROM users u JOIN festival_memberships m ON m.user_id = u.id WHERE lower(u.email) = lower($1) AND NOT u.is_demo LIMIT 1`, [email]);
  if (u) await withTx(async (tx) => { await notify(tx, u.festivalId, await roleUsers(tx, u.festivalId, 'admin'), { kind: 'account', title: 'Password reset requested', body: `${u.fullName} asked for a reset link. Verify their identity before issuing one.`, link: '/admin/users' }); });
  return { message: 'If that account exists, the festival office has been told. Collect your reset link from them.' };
}, 202));
authRoutes.post('/password-reset/complete', registerLimiter, h((req) => {
  const p = parse(z.object({ token: z.string().min(20).max(100), password: passwordSchema }), req.body);
  return completeReset(p.token, p.password);
}));
const ORDER: Role[] = ['admin', 'club', 'vendor', 'attendee', 'security', 'guest'];
authRoutes.get('/demo-accounts', h(async (req) => {
  if (!env.DEMO_MODE) return { enabled: false, accounts: [] };
  const a = req.actor ? await loadActor(cookieValue(req.headers.cookie, SESSION_COOKIE)) : null;
  const rows = await db.q(`SELECT u.email, u.full_name, m.role, coalesce(c.name, v.name) AS affiliation FROM users u JOIN festival_memberships m ON m.user_id = u.id JOIN festivals f ON f.id = m.festival_id AND f.kind <> 'simulation'
    LEFT JOIN club_members cm ON cm.user_id = u.id LEFT JOIN clubs c ON c.id = cm.club_id LEFT JOIN vendor_members vm ON vm.user_id = u.id LEFT JOIN vendors v ON v.id = vm.vendor_id WHERE u.is_demo ORDER BY u.created_at, u.email`);
  return { enabled: true, password: env.DEMO_PASSWORD, current: a?.email ?? null, accounts: rows.sort((x, y) => ORDER.indexOf(x.role) - ORDER.indexOf(y.role)) };
}));
