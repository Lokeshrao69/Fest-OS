import { Router } from 'express';
import { z } from 'zod';
import { announcementSchema } from '@festos/shared';
import { db, withTx } from '../../database/pool.ts';
import { allow, h, me, pageOf, parse } from '../../middleware/http.ts';
import { activity, audit } from '../audit/service.ts';
import { emit, rooms } from '../../realtime/io.ts';

export const notificationRoutes = Router();
notificationRoutes.get('/', h(async (req) => {
  const a = me(req); const p = pageOf(req);
  return { unread: (await db.one('SELECT count(*) AS n FROM notifications WHERE user_id=$1 AND festival_id=$2 AND read_at IS NULL', [a.userId, a.festivalId]))!.n, items: await db.q('SELECT id, kind, title, body, link, read_at, created_at FROM notifications WHERE user_id=$1 AND festival_id=$2 ORDER BY id DESC LIMIT $3 OFFSET $4', [a.userId, a.festivalId, p.limit, p.offset]) };
}));
notificationRoutes.post('/read', h(async (req) => {
  const a = me(req); const { ids } = parse(z.object({ ids: z.array(z.int()).max(200).optional() }), req.body ?? {});
  await db.q('UPDATE notifications SET read_at = now() WHERE user_id=$1 AND festival_id=$2 AND read_at IS NULL AND ($3::bigint[] IS NULL OR id = ANY($3))', [a.userId, a.festivalId, ids ?? null]);
}));

export const announcementRoutes = Router();
announcementRoutes.get('/', allow('announce'), h((req) => db.q('SELECT n.*, u.full_name AS author, e.title AS event, v.name AS venue FROM announcements n LEFT JOIN users u ON u.id = n.created_by LEFT JOIN events e ON e.id = n.event_id LEFT JOIN venues v ON v.id = n.venue_id WHERE n.festival_id=$1 ORDER BY n.created_at DESC LIMIT 100', [me(req).festivalId])));
announcementRoutes.post('/', allow('announce'), h((req) => {
  const a = me(req); const p = parse(announcementSchema, req.body);
  return withTx(async (tx) => {
    // Event audience: registered or planning to attend. Venue audience: anyone with an upcoming event there, or inside now.
    const n = (await tx.one(`INSERT INTO announcements (festival_id, title, body, category, audience, event_id, venue_id, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, [a.festivalId, p.title, p.body, p.category, p.audience, p.eventId ?? null, p.venueId ?? null, a.userId]))!;
    const sent = await tx.q(`INSERT INTO notifications (festival_id, user_id, kind, title, body)
      SELECT DISTINCT m.festival_id, m.user_id, 'announcement:' || $5::text, $2::text, $3::text FROM festival_memberships m WHERE m.festival_id = $1 AND (
        $4 = 'everyone' OR m.role = $4
        OR ($4 = 'event' AND (EXISTS (SELECT 1 FROM event_registrations r WHERE r.event_id = $6 AND r.user_id = m.user_id) OR EXISTS (SELECT 1 FROM itinerary_items r WHERE r.event_id = $6 AND r.user_id = m.user_id)))
        OR ($4 = 'venue' AND (EXISTS (SELECT 1 FROM itinerary_items r JOIN events e ON e.id = r.event_id WHERE e.venue_id = $7 AND e.end_time > now() AND r.user_id = m.user_id)
          OR EXISTS (SELECT 1 FROM admissions x JOIN passes ps ON ps.id = x.pass_id WHERE x.venue_id = $7 AND x.exited_at IS NULL AND ps.user_id = m.user_id)))) RETURNING user_id`, [a.festivalId, p.title, p.body, p.audience, p.category, p.eventId ?? null, p.venueId ?? null]);
    await tx.q('UPDATE announcements SET recipients=$2 WHERE id=$1', [n.id, sent.length]);
    await activity(tx, a.festivalId, 'announcement', `Announcement: ${p.title}`, p.category === 'urgent' ? 'bad' : 'info');
    await audit(tx, a, 'announcement.send', 'announcement', n.id, { audience: p.audience, recipients: sent.length });
    tx.afterCommit(() => emit(rooms.everyone(a.festivalId), 'notifications'));
    return { id: n.id, recipients: sent.length };
  });
}, 201));
