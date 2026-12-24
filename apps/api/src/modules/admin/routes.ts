import { Router } from 'express';
import { z } from 'zod';
import { can, clubSchema, festivalSchema, ROLES, rolesWith, userCreateSchema, type Power } from '@festos/shared';
import { db, withTx } from '../../database/pool.ts';
import { allow, demoOnly, h, idParam, me, pageOf, parse } from '../../middleware/http.ts';
import { forbidden, notFound } from '../../utilities/errors.ts';
import { audit } from '../audit/service.ts';
import { connectedClients, emit, rooms } from '../../realtime/io.ts';
import { reconcile } from '../wallet/ledger.ts';
import * as users from '../users/service.ts';
import { PUBLIC_EVENTS } from '../events/routes.ts';
import { simulationRoutes } from '../simulation/routes.ts';
import { labRoutes } from '../simulation/lab.ts';
import { resetDemo } from '../simulation/demo.ts';

export const adminRoutes = Router();

/** Shared for one second per festival, so a room full of open dashboards costs one set of aggregates per second. */
const cache = new Map<string, { at: number; value: Promise<unknown> }>();
function cached<T>(key: string, ms: number, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ms) return hit.value as Promise<T>;
  if (cache.size > 200) cache.clear();
  const value = load();
  cache.set(key, { at: Date.now(), value });
  value.catch(() => cache.delete(key));
  return value;
}
const MONEY_FEED = ['payment', 'refund', 'topup'];
adminRoutes.get('/overview', allow('overview'), h(async (req) => {
  const { festivalId: f, role } = me(req);
  const o = await cached(`overview:${f}`, 1000, async () => {
    const [metrics, venues, feed, upcoming, guests, stalls] = await Promise.all([
      db.one(`SELECT
        (SELECT count(*) FROM festival_memberships WHERE festival_id=$1 AND role='attendee') AS registered,
        (SELECT count(DISTINCT a.pass_id) FROM admissions a JOIN passes p ON p.id = a.pass_id WHERE a.festival_id=$1 AND p.pass_type='attendee') AS unique_attendees,
        (SELECT count(*) FROM admissions WHERE festival_id=$1 AND layer='campus' AND exited_at IS NULL) AS on_campus,
        (SELECT coalesce(sum(occupancy),0) FROM venues WHERE festival_id=$1 AND category<>'gate') AS in_venues,
        (SELECT count(*) FROM scans WHERE festival_id=$1 AND result='approved') AS entry_scans,
        (SELECT count(*) FROM events WHERE festival_id=$1 AND status='scheduled' AND now() >= start_time AND now() < end_time) AS live_events,
        (SELECT count(*) FROM events WHERE festival_id=$1 AND status='scheduled' AND start_time > now()) AS upcoming_events,
        (SELECT count(*) FROM bookings WHERE festival_id=$1 AND status='pending') AS pending_bookings,
        (SELECT count(*) FROM bookings WHERE festival_id=$1 AND status='approved') AS approved_bookings,
        (SELECT coalesce(sum(amount_paise),0) FROM mock_topups WHERE festival_id=$1 AND status='succeeded') AS topups_paise,
        (SELECT coalesce(sum(amount_paise),0) FROM payments WHERE festival_id=$1) AS sales_paise,
        (SELECT count(*) FROM payments WHERE festival_id=$1) AS sales_count,
        (SELECT coalesce(sum(balance_paise),0) FROM ledger_accounts WHERE festival_id=$1 AND kind='vendor_proceeds') AS proceeds_paise,
        (SELECT count(*) FROM guests g JOIN invitations i ON i.guest_id=g.id WHERE g.festival_id=$1 AND i.status='accepted') AS guests_expected,
        (SELECT count(DISTINCT a.pass_id) FROM admissions a JOIN passes p ON p.id=a.pass_id WHERE a.festival_id=$1 AND p.guest_id IS NOT NULL) AS guests_arrived,
        (SELECT count(*) FROM redemption_attempts WHERE festival_id=$1 AND outcome NOT IN ('success','replayed_original','INSUFFICIENT_FUNDS','TOKEN_EXPIRED') AND created_at > now() - interval '24 hours')
          + (SELECT count(*) FROM scans WHERE festival_id=$1 AND result IN ('invalid','revoked','expired') AND created_at > now() - interval '24 hours') AS security_alerts,
        (SELECT count(*) FROM incidents WHERE festival_id=$1 AND status<>'resolved') AS open_incidents,
        (SELECT count(*) FROM refunds WHERE festival_id=$1 AND status='requested') AS pending_refunds`, [f]),
      db.q(`SELECT id, name, category, occupancy, capacity, admissions_paused, status, map_node FROM venues WHERE festival_id=$1 AND zone IS NOT NULL ORDER BY occupancy::float / capacity DESC`, [f]),
      db.q('SELECT id, kind, message, severity, amount_paise, created_at FROM activity WHERE festival_id=$1 ORDER BY id DESC LIMIT 40', [f]),
      db.q(`${PUBLIC_EVENTS} WHERE e.festival_id=$1 AND e.status='scheduled' AND e.end_time > now() ORDER BY e.start_time LIMIT 12`, [f]),
      db.q(`SELECT g.id, g.name, g.category, g.arrival_at, g.reporting_at, g.reporting_place, i.status, (SELECT min(entered_at) FROM admissions x WHERE x.pass_id=p.id) AS arrived_at FROM guests g JOIN invitations i ON i.guest_id=g.id LEFT JOIN passes p ON p.guest_id=g.id WHERE g.festival_id=$1 AND i.status IN ('invited','accepted') ORDER BY g.reporting_at NULLS LAST LIMIT 12`, [f]),
      db.q(`SELECT v.id, v.name, v.stall_code, v.status, count(p.id) AS orders, coalesce(sum(p.amount_paise - p.refunded_paise),0) AS net_paise FROM vendors v LEFT JOIN payments p ON p.vendor_id=v.id WHERE v.festival_id=$1 GROUP BY v.id ORDER BY net_paise DESC`, [f]),
    ]);
    return { metrics, venues, feed, upcoming, guests, stalls, connected: connectedClients(), generatedAt: new Date().toISOString() };
  });
  if (can(role, 'money')) return o;
  const { topupsPaise: _t, salesPaise: _s, salesCount: _c, proceedsPaise: _p, pendingRefunds: _r, ...metrics } = o.metrics!;
  return { ...o, metrics, stalls: [], feed: o.feed.filter((x) => !MONEY_FEED.includes(x.kind)) };
}));
/** Hourly series for the last N hours, with empty hours filled in so gaps read as zero rather than disappearing. */
adminRoutes.get('/analytics', allow('overview'), h(async (req) => {
  const { festivalId: f, role } = me(req); const hours = parse(z.coerce.number().int().min(1).max(96).default(24), req.query.hours);
  const unit = hours <= 2 ? { trunc: 'minute', step: '1 minute' } : { trunc: 'hour', step: '1 hour' };
  const all = await cached(`analytics:${f}:${hours}`, 1500, async () => {
    const series = `generate_series(date_trunc('${unit.trunc}', now() - make_interval(hours => $2)), date_trunc('${unit.trunc}', now()), interval '${unit.step}') AS s(t)`;
    const [money, footfall, bookings, categories] = await Promise.all([
      db.q(`SELECT s.t, coalesce(p.paise,0) AS sales, coalesce(t.paise,0) AS topups FROM ${series}
        LEFT JOIN (SELECT date_trunc('${unit.trunc}', created_at) AS b, sum(amount_paise) AS paise FROM payments WHERE festival_id=$1 AND created_at > now() - make_interval(hours => $2 + 1) GROUP BY 1) p ON p.b = s.t
        LEFT JOIN (SELECT date_trunc('${unit.trunc}', settled_at) AS b, sum(amount_paise) AS paise FROM mock_topups WHERE festival_id=$1 AND status='succeeded' AND settled_at > now() - make_interval(hours => $2 + 1) GROUP BY 1) t ON t.b = s.t ORDER BY 1`, [f, hours]),
      db.q(`SELECT s.t, coalesce(x.entries,0) AS entries, coalesce(x.exits,0) AS exits FROM ${series} LEFT JOIN (SELECT date_trunc('${unit.trunc}', c.created_at) AS b, count(*) FILTER (WHERE result='approved') AS entries, count(*) FILTER (WHERE result='exit_recorded') AS exits FROM scans c JOIN venues v ON v.id=c.venue_id AND v.category='gate' WHERE c.festival_id=$1 AND c.created_at > now() - make_interval(hours => $2 + 1) GROUP BY 1) x ON x.b = s.t ORDER BY 1`, [f, hours]),
      db.q('SELECT status, count(*) AS n FROM bookings WHERE festival_id=$1 GROUP BY 1', [f]),
      db.q(`SELECT e.category, sum(e.registered_count) AS registrations FROM events e WHERE e.festival_id=$1 GROUP BY 1 ORDER BY 2 DESC`, [f]),
    ]);
    return { money, footfall, bookings, categories };
  });
  return can(role, 'money') ? all : { ...all, money: [] };
}));
adminRoutes.get('/occupancy', allow('overview'), h((req) => db.q(`SELECT v.id, v.name, v.occupancy, v.capacity, v.admissions_paused, (SELECT count(*) FROM admissions a WHERE a.venue_id=v.id AND a.exited_at IS NULL) AS counted, (SELECT count(*) FROM admissions a WHERE a.venue_id=v.id) AS visits FROM venues v WHERE v.festival_id=$1 AND v.zone IS NOT NULL ORDER BY v.name`, [me(req).festivalId])));
adminRoutes.get('/reconciliation', allow('money'), h((req) => reconcile(db, me(req).festivalId)));
adminRoutes.get('/ledger', allow('money'), h((req) => { const p = pageOf(req); return db.q(`SELECT t.id, t.kind, t.description, t.created_at, count(*) OVER () AS total, (SELECT json_agg(json_build_object('account', CASE a.kind WHEN 'attendee_wallet' THEN 'Wallet ' || left(a.id::text, 8) WHEN 'vendor_proceeds' THEN v.name ELSE 'Mock funding' END, 'kind', a.kind, 'amountPaise', e.amount_paise, 'balanceAfter', e.balance_after) ORDER BY e.amount_paise) FROM ledger_entries e JOIN ledger_accounts a ON a.id=e.account_id LEFT JOIN vendors v ON v.id=a.vendor_id WHERE e.transaction_id=t.id) AS entries FROM ledger_transactions t WHERE t.festival_id=$1 ORDER BY t.created_at DESC, t.id LIMIT $2 OFFSET $3`, [me(req).festivalId, p.limit, p.offset]); }));
adminRoutes.get('/staff', allow('incidents'), h((req) => db.q(`SELECT u.id, u.full_name, m.role, ARRAY(SELECT x.checkpoint_id FROM checkpoint_assignments x JOIN checkpoints c ON c.id=x.checkpoint_id WHERE x.user_id=u.id AND c.festival_id=$1) AS checkpoint_ids FROM users u JOIN festival_memberships m ON m.user_id=u.id WHERE m.festival_id=$1 AND (m.role = 'security' OR m.role = ANY($2)) ORDER BY m.role DESC, u.full_name LIMIT 200`, [me(req).festivalId, rolesWith('incidents')])));
const csv = (rows: Record<string, unknown>[]) => { if (!rows.length) return ''; const cols = Object.keys(rows[0]).filter((c) => c !== 'total');
  // Leading = + - @ would run as a formula in a spreadsheet, so text cells starting with them are quoted off.
  const cell = (v: unknown) => { const s = v instanceof Date ? v.toISOString() : v === null || v === undefined ? '' : String(v); return `"${(typeof v === 'string' && /^[=+\-@\t]/.test(s) ? `'${s}` : s).replaceAll('"', '""')}"`; };
  return [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\r\n'); };
const EXPORT_POWER: Record<string, Power> = { settlements: 'money', ledger: 'money', bookings: 'bookings', footfall: 'fest' };
const EXPORTS: Record<string, string> = {
  settlements: `SELECT v.stall_code, v.name AS stall, count(p.id) AS sales, coalesce(sum(p.amount_paise),0) AS gross_paise, coalesce(sum(p.refunded_paise),0) AS refunded_paise, a.balance_paise AS net_proceeds_paise FROM vendors v JOIN ledger_accounts a ON a.vendor_id=v.id LEFT JOIN payments p ON p.vendor_id=v.id WHERE v.festival_id=$1 GROUP BY v.id, a.balance_paise ORDER BY 1`,
  ledger: `SELECT t.created_at, t.kind, t.id AS transaction_id, a.kind AS account_kind, a.id AS account_id, e.amount_paise, e.balance_after AS balance_after_paise FROM ledger_entries e JOIN ledger_transactions t ON t.id=e.transaction_id JOIN ledger_accounts a ON a.id=e.account_id WHERE e.festival_id=$1 ORDER BY e.id LIMIT 50000`,
  bookings: `SELECT b.title, c.name AS club, v.name AS venue, b.start_time, b.end_time, b.headcount, b.status, b.decision_reason FROM bookings b JOIN clubs c ON c.id=b.club_id JOIN venues v ON v.id=b.venue_id WHERE b.festival_id=$1 ORDER BY b.start_time`,
  footfall: `SELECT v.name AS venue, count(*) AS visits, count(DISTINCT a.pass_id) AS unique_people, v.capacity FROM admissions a JOIN venues v ON v.id=a.venue_id WHERE a.festival_id=$1 GROUP BY v.id ORDER BY 2 DESC`,
};
adminRoutes.get('/exports/:name', h(async (req, res) => {
  const a = me(req); const name = String(req.params.name); if (!Object.hasOwn(EXPORTS, name)) throw notFound('Report');
  if (!can(a.role, EXPORT_POWER[name])) throw forbidden();
  const rows = await db.q(EXPORTS[name], [a.festivalId]);
  await audit(db, a, 'report.export', 'report', name, { rows: rows.length });
  res.type('text/csv').attachment(`festos-${name}.csv`).send('\ufeff' + csv(rows));
}));

// Everything below is for the administrator only.
adminRoutes.use(allow('system'));
adminRoutes.get('/audit-logs', h((req) => { const p = pageOf(req); return db.q(`SELECT l.id, l.action, l.entity, l.entity_id, l.meta, l.request_id, l.created_at, u.full_name AS actor, count(*) OVER () AS total FROM audit_logs l LEFT JOIN users u ON u.id=l.actor_id WHERE l.festival_id=$1 AND ($4::text IS NULL OR l.action LIKE $4 || '%') ORDER BY l.id DESC LIMIT $2 OFFSET $3`, [me(req).festivalId, p.limit, p.offset, parse(z.string().regex(/^[a-z_.]{1,40}$/).optional(), req.query.action || undefined) ?? null]); }));
adminRoutes.get('/security', h(async (req) => {
  const f = me(req).festivalId;
  const [outcomes, attempts, scans, logins] = await Promise.all([
    db.q('SELECT outcome, count(*) AS n FROM redemption_attempts WHERE festival_id=$1 GROUP BY 1 ORDER BY 2 DESC', [f]),
    db.q(`SELECT r.id, r.outcome, r.created_at, v.name AS vendor FROM redemption_attempts r LEFT JOIN vendors v ON v.id=r.vendor_id WHERE r.festival_id=$1 AND r.outcome NOT IN ('success','replayed_original') ORDER BY r.id DESC LIMIT 30`, [f]),
    db.q(`SELECT s.id, s.result, s.created_at, c.name AS checkpoint FROM scans s JOIN checkpoints c ON c.id=s.checkpoint_id WHERE s.festival_id=$1 AND s.result NOT IN ('approved','exit_recorded') ORDER BY s.id DESC LIMIT 30`, [f]),
    db.q(`SELECT count(*) AS failed, count(DISTINCT actor_id) AS accounts FROM audit_logs WHERE festival_id=$1 AND action='auth.login_failed' AND created_at > now() - interval '24 hours'`, [f]),
  ]);
  return { outcomes, attempts, scans, logins: logins[0] };
}));

// Users
adminRoutes.get('/users', h((req) => users.listUsers(me(req), { search: parse(z.string().max(80).optional(), req.query.search), role: parse(z.enum(ROLES).optional(), req.query.role || undefined), ...pageOf(req) })));
adminRoutes.post('/users', h((req) => users.adminCreateUser(me(req), parse(userCreateSchema, req.body)), 201));
adminRoutes.post('/users/:id/role', h((req) => { const p = parse(z.object({ role: z.enum(ROLES), clubId: z.uuid().nullish(), vendorId: z.uuid().nullish() }), req.body); return users.changeRole(me(req), idParam(req), p.role, p); }));
adminRoutes.post('/users/:id/status', h((req) => users.setStatus(me(req), idParam(req), parse(z.object({ status: z.enum(['active', 'suspended']) }), req.body).status)));
adminRoutes.post('/users/:id/reset-link', h((req) => users.issueReset(me(req), idParam(req))));
adminRoutes.get('/clubs', h((req) => db.q('SELECT id, name, category FROM clubs WHERE festival_id=$1 ORDER BY name', [me(req).festivalId])));
adminRoutes.post('/clubs', h((req) => {
  const a = me(req); const c = parse(clubSchema, req.body);
  const slug = `${c.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Date.now().toString(36)}`;
  return withTx(async (tx) => {
    const club = (await tx.one('INSERT INTO clubs (festival_id, slug, name, category) VALUES ($1,$2,$3,$4) RETURNING id, name', [a.festivalId, slug, c.name, c.category || 'General']))!;
    await audit(tx, a, 'club.create', 'club', club.id, { name: c.name });
    return club;
  });
}, 201));
adminRoutes.put('/staff/:id/checkpoints', h((req) => {
  const a = me(req); const id = idParam(req); const { checkpointIds } = parse(z.object({ checkpointIds: z.array(z.uuid()).max(50) }), req.body);
  return withTx(async (tx) => {
    if (!(await tx.one(`SELECT 1 FROM festival_memberships WHERE festival_id=$1 AND user_id=$2 AND role='security'`, [a.festivalId, id]))) throw notFound('Security member');
    await tx.q('DELETE FROM checkpoint_assignments x USING checkpoints c WHERE c.id=x.checkpoint_id AND c.festival_id=$1 AND x.user_id=$2', [a.festivalId, id]);
    await tx.q('INSERT INTO checkpoint_assignments (checkpoint_id, user_id) SELECT id, $2 FROM checkpoints WHERE festival_id=$1 AND id = ANY($3)', [a.festivalId, id, checkpointIds]);
    await audit(tx, a, 'staff.checkpoints', 'user', id, { count: checkpointIds.length });
    tx.afterCommit(() => emit(rooms.user(id), 'checkpoints'));
    return { id };
  });
}));

// Festival settings
adminRoutes.put('/festival', h((req) => {
  const a = me(req); const p = parse(festivalSchema, req.body);
  return withTx(async (tx) => {
    await tx.q('UPDATE festivals SET name=$2, tagline=$3, starts_on=$4, ends_on=$5, registration_open=$6, amber_pct=$7, red_pct=$8, token_ttl_seconds=$9 WHERE id=$1', [a.festivalId, p.name, p.tagline, p.startsOn, p.endsOn, p.registrationOpen, p.amberPct, p.redPct, p.tokenTtlSeconds]);
    await audit(tx, a, 'festival.update', 'festival', a.festivalId, p);
    tx.afterCommit(() => emit(rooms.everyone(a.festivalId), 'festival'));
    return { ok: true };
  });
}));
adminRoutes.post('/demo/reset', demoOnly, h((req) => resetDemo(me(req))));
adminRoutes.use('/simulation', demoOnly, simulationRoutes);
adminRoutes.use('/lab', demoOnly, labRoutes);
