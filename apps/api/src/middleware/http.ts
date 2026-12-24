import type { NextFunction, Request, Response } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { z, type ZodType } from 'zod';
import { can, type Power, type Role } from '@festos/shared';
import { env } from '../config/env.ts';
import { AppError, badRequest, forbidden, isPg } from '../utilities/errors.ts';
import { log } from '../utilities/logger.ts';
import { cookieValue, loadActor, SESSION_COOKIE, type Actor } from '../security/session.ts';

declare module 'express-serve-static-core' { interface Request { actor?: Actor; id: string } }

/** Wraps a handler: whatever it returns is sent as { data }. */
export const h = (fn: (req: Request, res: Response) => unknown, status = 200) => async (req: Request, res: Response) => {
  const data = await fn(req, res);
  if (!res.headersSent) res.status(status).json({ data: data ?? null });
};
export function parse<T extends ZodType>(schema: T, input: unknown): z.output<T> {
  const r = schema.safeParse(input);
  if (!r.success) throw new AppError(400, 'VALIDATION', r.error.issues[0]?.message ?? 'Invalid input', r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
  return r.data;
}
export const idParam = (req: Request, name = 'id') => parse(z.uuid({ message: 'Invalid identifier' }), req.params[name]);
export const pageOf = (req: Request, max = 100) => parse(z.object({ limit: z.coerce.number().int().min(1).max(max).default(Math.min(50, max)), offset: z.coerce.number().int().min(0).max(100_000).default(0) }), { limit: req.query.limit, offset: req.query.offset });
export function idempotencyKey(req: Request): string {
  const k = req.get('idempotency-key');
  if (!k || !/^[A-Za-z0-9_-]{8,80}$/.test(k)) throw badRequest('Idempotency-Key header is required');
  return k;
}

/** Attaches the actor when a valid session exists, and enforces CSRF for cookie-authenticated writes. */
export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  const actor = await loadActor(cookieValue(req.headers.cookie, SESSION_COOKIE), req.get('x-festival-id'));
  if (actor) {
    actor.ip = req.ip; actor.requestId = req.id; req.actor = actor;
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !req.path.startsWith('/public/') && req.path !== '/auth/login') {
      const given = Buffer.from(req.get('x-csrf-token') ?? ''); const want = Buffer.from(actor.csrfToken);
      if (given.length !== want.length || !timingSafeEqual(given, want)) throw new AppError(403, 'CSRF', 'Your session changed. Reload the page and try again.');
    }
  }
  next();
}
export const me = (req: Request): Actor => { if (!req.actor) throw new AppError(401, 'UNAUTHENTICATED', 'Please sign in to continue'); return req.actor; };
/** Gate by role or by fest-wide power. Ownership is checked separately inside each service. */
export const allow = (...any: (Role | Power)[]) => (req: Request, _res: Response, next: NextFunction) => {
  const { role } = me(req);
  if (!any.some((x) => x === role || can(role, x as Power))) throw forbidden();
  next();
};
export const demoOnly = (_req: Request, _res: Response, next: NextFunction) => { if (!env.DEMO_MODE) throw new AppError(404, 'NOT_FOUND', 'Not found'); next(); };

const tooMany = (_req: Request, res: Response) => { res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Too many requests. Wait a moment and try again.' } }); };
/** Keyed by account when signed in, because a whole campus can share one public IP address. */
export const apiLimiter = rateLimit({ windowMs: 60_000, limit: env.RATE_LIMIT_PER_MINUTE, standardHeaders: 'draft-8', legacyHeaders: false, handler: tooMany, keyGenerator: (r) => (r as unknown as Request).actor?.userId ?? ipKeyGenerator(r.ip ?? '') });
const scale = env.NODE_ENV === 'test' ? 100 : 1;
/** Only failed logins count. Ten per address + account in 15 minutes. */
export const loginLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 10, skipSuccessfulRequests: true, standardHeaders: 'draft-8', legacyHeaders: false, handler: tooMany, keyGenerator: (r) => `${ipKeyGenerator(r.ip ?? '')}|${String(r.body?.email ?? '').toLowerCase().slice(0, 160)}` });
export const loginIpLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 200 * scale, skipSuccessfulRequests: true, standardHeaders: false, legacyHeaders: false, handler: tooMany });
export const registerLimiter = rateLimit({ windowMs: 60 * 60_000, limit: 300 * scale, standardHeaders: false, legacyHeaders: false, handler: tooMany });
export const inviteLimiter = rateLimit({ windowMs: 60_000, limit: 60 * scale, standardHeaders: false, legacyHeaders: false, handler: tooMany });

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  let e: AppError;
  if (err instanceof AppError) e = err;
  else if ((err as { type?: string }).type === 'entity.too.large') e = new AppError(413, 'TOO_LARGE', 'Request is too large');
  else if ((err as { type?: string }).type === 'entity.parse.failed') e = badRequest('Malformed JSON');
  else if (isPg(err, '23505')) e = new AppError(409, 'DUPLICATE', 'That already exists');
  else if (isPg(err, '23503')) e = new AppError(409, 'REFERENCE', 'A related record is missing or belongs elsewhere');
  else if (isPg(err, '23514')) e = new AppError(409, 'CONSTRAINT', 'That change would break a data rule');
  else if (/ECONNREFUSED|timeout exceeded when trying to connect|Connection terminated|the database system is/.test(String((err as Error)?.message) + String((err as { code?: string })?.code))) e = new AppError(503, 'DATABASE_UNAVAILABLE', 'The service is temporarily unavailable. Nothing was changed; please retry.');
  else e = new AppError(500, 'INTERNAL', 'Something went wrong on our side');
  if (e.status >= 500) log.error({ err, requestId: req.id, path: req.path }, 'request failed');
  res.status(e.status).json({ error: { code: e.code, message: e.message, details: e.details, requestId: req.id } });
}
/** Anonymous reads are keyed by address, so the ceiling is high enough for a campus behind one NAT. */
export const publicLimiter = rateLimit({ windowMs: 60_000, limit: Math.max(3000, env.RATE_LIMIT_PER_MINUTE), standardHeaders: false, legacyHeaders: false, handler: tooMany });
