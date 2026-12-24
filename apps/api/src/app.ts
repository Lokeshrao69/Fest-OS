import express from 'express';
import compression from 'compression';
import helmet from 'helmet';
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { env, ROOT } from './config/env.ts';
import { db, pool } from './database/pool.ts';
import { log } from './utilities/logger.ts';
import { AppError } from './utilities/errors.ts';
import { apiLimiter, authenticate, errorHandler, h, publicLimiter } from './middleware/http.ts';
import { authRoutes } from './modules/auth/routes.ts';
import { venueRoutes } from './modules/venues/routes.ts';
import { bookingRoutes } from './modules/bookings/routes.ts';
import { eventRoutes, PUBLIC_EVENTS } from './modules/events/routes.ts';
import { orderRoutes, paymentRequestRoutes, paymentRoutes, refundRoutes, walletRoutes } from './modules/payments/routes.ts';
import { stalls, vendorRoutes } from './modules/vendors/routes.ts';
import { guestRoutes, invitationRoutes, passRoutes } from './modules/guests/routes.ts';
import { checkinRoutes } from './modules/checkins/routes.ts';
import { announcementRoutes, notificationRoutes } from './modules/notifications/routes.ts';
import { incidentRoutes } from './modules/incidents/routes.ts';
import { bstRoutes } from './modules/festivals/routes.ts';
import { adminRoutes } from './modules/admin/routes.ts';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (env.TRUST_PROXY) app.set('trust proxy', env.TRUST_PROXY);
  app.use((req, res, next) => {
    req.id = randomUUID(); res.setHeader('x-request-id', req.id);
    const t = performance.now();
    // Invitation and reset links carry secrets in the path, so those segments are masked.
    res.on('finish', () => { if (req.path.startsWith('/api')) log.info({ id: req.id, method: req.method, path: req.path.replace(/(invitations|reset|invite)\/[\w-]{20,}/, '$1/[redacted]'), status: res.statusCode, ms: Math.round(performance.now() - t), role: req.actor?.role }, 'request'); });
    next();
  });
  app.use(helmet({
    contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", 'data:', 'blob:'], fontSrc: ["'self'", 'data:'], connectSrc: ["'self'", 'ws:', 'wss:'], mediaSrc: ["'self'", 'blob:'], workerSrc: ["'self'"], objectSrc: ["'none'"], frameAncestors: ["'none'"], baseUri: ["'none'"], formAction: ["'self'"], upgradeInsecureRequests: env.COOKIE_SECURE ? [] : null } },
    strictTransportSecurity: env.COOKIE_SECURE ? { maxAge: 15_552_000 } : false, referrerPolicy: { policy: 'no-referrer' },
  }));
  app.use((_req, res, next) => { res.setHeader('permissions-policy', 'camera=(self), microphone=(), geolocation=()'); next(); });
  app.use(compression());

  app.get('/healthz', (_req, res) => { res.json({ status: 'ok' }); });
  app.get('/readyz', async (_req, res) => { try { await pool.query('SELECT 1'); res.json({ status: 'ready' }); } catch { res.status(503).json({ status: 'database unavailable' }); } });

  const api = express.Router();
  api.use((req, res, next) => {
    const origin = req.get('origin');
    if (origin && env.WEB_ORIGINS.includes(origin)) { res.setHeader('access-control-allow-origin', origin); res.setHeader('access-control-allow-credentials', 'true'); res.vary('origin'); }
    if (req.method === 'OPTIONS') { res.setHeader('access-control-allow-headers', 'content-type,x-csrf-token,x-festival-id,idempotency-key'); res.setHeader('access-control-allow-methods', 'GET,POST,PUT,PATCH,DELETE'); return void res.sendStatus(204); }
    // Second CSRF layer, and the only one available for login: refuse writes from foreign origins outright.
    if (origin && req.method !== 'GET' && !env.WEB_ORIGINS.includes(origin) && new URL(origin).host !== req.get('host')) throw new AppError(403, 'ORIGIN', 'Requests from this site are not allowed');
    res.setHeader('cache-control', 'no-store');
    next();
  });
  api.use(express.json({ limit: '64kb' }));
  // ── Public, cacheable, no personal data. The service worker stores only this prefix.
  const open = express.Router();
  const publicFestival = () => db.one(`SELECT id, slug, name, tagline, kind, starts_on, ends_on, timezone, registration_open, amber_pct, red_pct FROM festivals WHERE kind <> 'simulation' ORDER BY created_at LIMIT 1`);
  open.use((_req, res, next) => { res.setHeader('cache-control', 'public, max-age=5'); next(); });
  open.get('/festival', h(publicFestival));
  open.get('/events', h(async () => { const f = await publicFestival(); return f ? db.q(`${PUBLIC_EVENTS} WHERE e.festival_id=$1 ORDER BY e.start_time, e.id LIMIT 500`, [f.id]) : []; }));
  open.get('/map', h(async () => { const f = await publicFestival(); return f ? { venues: await db.q(`SELECT id, name, category, zone, capacity, occupancy, admissions_paused, status, map_node, accessible, accessibility_notes, location FROM venues WHERE festival_id=$1 AND map_node IS NOT NULL`, [f.id]), stalls: await stalls(db, f.id) } : null; }));
  open.get('/announcements', h(async () => { const f = await publicFestival(); return f ? db.q(`SELECT id, title, body, category, created_at FROM announcements WHERE festival_id=$1 AND audience IN ('everyone','attendee') ORDER BY created_at DESC LIMIT 20`, [f.id]) : []; }));
  api.use('/public', publicLimiter, open);
  api.use('/invitations', invitationRoutes);

  api.use(authenticate, apiLimiter);
  api.use('/auth', authRoutes);
  api.use('/venues', venueRoutes);
  api.use('/bookings', bookingRoutes);
  api.use('/events', eventRoutes);
  api.use('/wallet', walletRoutes);
  api.use('/payment-requests', paymentRequestRoutes);
  api.use('/payments', paymentRoutes);
  api.use('/refunds', refundRoutes);
  api.use('/vendor/orders', orderRoutes);
  api.use('/vendors', vendorRoutes);
  api.use('/guests', guestRoutes);
  api.use('/passes', passRoutes);
  api.use('/notifications', notificationRoutes);
  api.use('/announcements', announcementRoutes);
  api.use('/incidents', incidentRoutes);
  api.use('/bst', bstRoutes);
  api.use('/admin', adminRoutes);
  api.use(checkinRoutes);
  api.use(() => { throw new AppError(404, 'NOT_FOUND', 'No such endpoint'); });
  app.use('/api/v1', api);

  // One origin for app and API keeps cookies, CORS and sockets simple.
  const dist = resolve(ROOT, 'apps/web/dist');
  if (existsSync(dist)) {
    app.use(express.static(dist, { index: false, setHeaders: (res, p) => { res.setHeader('cache-control', /[\\/]assets[\\/]/.test(p) ? 'public, max-age=31536000, immutable' : 'no-cache'); } }));
    app.get(/^(?!\/(api|socket\.io)\/).*/, (_req, res) => { res.setHeader('cache-control', 'no-cache'); res.sendFile(resolve(dist, 'index.html')); });
  }
  app.use(errorHandler);
  return app;
}
