import { Router } from 'express';
import { z } from 'zod';
import { maintenanceSchema, venueSchema } from '@festos/shared';
import { db, withTx } from '../../database/pool.ts';
import { allow, h, idParam, me, parse } from '../../middleware/http.ts';
import { conflict, isPg, notFound } from '../../utilities/errors.ts';
import { audit, activity } from '../audit/service.ts';
import { lockSchedule } from '../bookings/service.ts';
import { emit, rooms } from '../../realtime/io.ts';

export const venueRoutes = Router();
const COLS = `v.id, v.slug, v.name, v.description, v.location, v.area, v.category, v.zone, v.capacity, v.has_projector, v.has_audio, v.has_mics, v.has_stage, v.accessible, v.accessibility_notes, v.is_indoor, v.bookable, v.status, v.setup_minutes, v.cleanup_minutes, v.admissions_paused, v.occupancy, v.map_node`;
venueRoutes.get('/', h((req) => db.q(`SELECT ${COLS} FROM venues v WHERE v.festival_id = $1 ORDER BY v.bookable DESC, v.capacity DESC, v.name`, [me(req).festivalId])));

const range = z.object({ from: z.iso.datetime({ offset: true }), to: z.iso.datetime({ offset: true }) }).refine((r) => Date.parse(r.to) - Date.parse(r.from) <= 62 * 86_400_000, 'Range too large');
/** Busy blocks for calendars. Other clubs' requests show only as "Reserved", without details. */
venueRoutes.get('/schedule', allow('club', 'admin'), h(async (req) => {
  const a = me(req); const r = parse(range, req.query);
  const bookings = await db.q(
    `SELECT b.id, b.venue_id, b.start_time, b.end_time, b.blocked_from, b.blocked_until, b.status, b.club_id = ANY($4) AS mine,
       CASE WHEN $5 OR b.club_id = ANY($4) THEN b.title ELSE 'Reserved' END AS title, CASE WHEN $5 OR b.club_id = ANY($4) THEN c.name END AS club
     FROM bookings b JOIN clubs c ON c.id = b.club_id
     WHERE b.festival_id = $1 AND b.blocked_from < $3 AND b.blocked_until > $2 AND (b.status IN ('approved','completed') OR (b.status = 'pending' AND ($5 OR b.club_id = ANY($4)))) ORDER BY b.start_time`,
    [a.festivalId, r.from, r.to, a.clubIds, a.role === 'admin']);
  const maintenance = await db.q(`SELECT m.id, m.venue_id, m.start_time, m.end_time, m.reason FROM venue_maintenance m JOIN venues v ON v.id = m.venue_id WHERE v.festival_id = $1 AND m.start_time < $3 AND m.end_time > $2`, [a.festivalId, r.from, r.to]);
  return { bookings, maintenance };
}));
venueRoutes.get('/:id/availability', h(async (req) => {
  const a = me(req); const r = parse(range, req.query);
  return db.q(`SELECT lower(vh.period) AS "from", upper(vh.period) AS "until", CASE WHEN vh.maintenance_id IS NULL THEN 'booking' ELSE 'maintenance' END AS kind
    FROM venue_holds vh JOIN venues v ON v.id = vh.venue_id WHERE v.id = $1 AND v.festival_id = $2 AND vh.period && tstzrange($3, $4) ORDER BY vh.period`, [idParam(req), a.festivalId, r.from, r.to]);
}));

const save = (p: z.output<typeof venueSchema>) => [p.name, p.description, p.location, p.area, p.category, p.zone, p.capacity, p.hasProjector, p.hasAudio, p.hasMics, p.hasStage, p.accessible, p.accessibilityNotes, p.isIndoor, p.status, p.setupMinutes, p.cleanupMinutes];
venueRoutes.post('/', allow('admin'), h((req) => {
  const a = me(req); const p = parse(venueSchema, req.body);
  return withTx(async (tx) => {
    const slug = `${p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Date.now().toString(36)}`;
    const v = await tx.one(`INSERT INTO venues (festival_id, slug, name, description, location, area, category, zone, capacity, has_projector, has_audio, has_mics, has_stage, accessible, accessibility_notes, is_indoor, status, setup_minutes, cleanup_minutes)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING id`, [a.festivalId, slug, ...save(p)]);
    await tx.q('INSERT INTO checkpoints (festival_id, venue_id, name) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [a.festivalId, v!.id, `${p.name} door`]);
    await audit(tx, a, 'venue.create', 'venue', v!.id, { name: p.name });
    tx.afterCommit(() => emit(rooms.everyone(a.festivalId), 'venues'));
    return v;
  });
}, 201));
venueRoutes.put('/:id', allow('admin'), h((req) => {
  const a = me(req); const id = idParam(req); const p = parse(venueSchema, req.body);
  return withTx(async (tx) => {
    try {
      const v = await tx.one(`UPDATE venues SET name=$3, description=$4, location=$5, area=$6, category=$7, zone=$8, capacity=$9, has_projector=$10, has_audio=$11, has_mics=$12, has_stage=$13, accessible=$14, accessibility_notes=$15, is_indoor=$16, status=$17, setup_minutes=$18, cleanup_minutes=$19
        WHERE id=$1 AND festival_id=$2 RETURNING id`, [id, a.festivalId, ...save(p)]);
      if (!v) throw notFound('Venue');
      await audit(tx, a, 'venue.update', 'venue', id, { capacity: p.capacity, status: p.status });
      tx.afterCommit(() => emit(rooms.everyone(a.festivalId), 'venues'));
      return v;
    } catch (e) { if (isPg(e, '23514', 'occupancy_within_capacity')) throw conflict('OCCUPIED', 'More people are inside than the new capacity allows'); throw e; }
  });
}));
venueRoutes.post('/:id/admissions', allow('admin'), h((req) => {
  const a = me(req); const id = idParam(req); const { paused } = parse(z.object({ paused: z.boolean() }), req.body);
  return withTx(async (tx) => {
    const v = await tx.one('UPDATE venues SET admissions_paused = $3 WHERE id = $1 AND festival_id = $2 RETURNING name', [id, a.festivalId, paused]);
    if (!v) throw notFound('Venue');
    await audit(tx, a, paused ? 'venue.pause_admissions' : 'venue.resume_admissions', 'venue', id);
    await activity(tx, a.festivalId, 'capacity', `Admissions ${paused ? 'paused' : 'resumed'} at ${v.name}`, paused ? 'warn' : 'good');
    tx.afterCommit(() => emit(rooms.everyone(a.festivalId), 'venues'));
    return { id, paused };
  });
}));
venueRoutes.get('/maintenance', allow('admin'), h((req) => db.q(`SELECT m.*, v.name AS venue FROM venue_maintenance m JOIN venues v ON v.id = m.venue_id WHERE v.festival_id = $1 AND m.end_time > now() ORDER BY m.start_time LIMIT 100`, [me(req).festivalId])));
venueRoutes.post('/:id/maintenance', allow('admin'), h((req) => {
  const a = me(req); const id = idParam(req); const p = parse(maintenanceSchema, req.body);
  return withTx(async (tx) => {
    if (!(await tx.one('SELECT 1 FROM venues WHERE id = $1 AND festival_id = $2', [id, a.festivalId]))) throw notFound('Venue');
    await lockSchedule(tx, id);
    try {
      const m = await tx.one('INSERT INTO venue_maintenance (venue_id, start_time, end_time, reason, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id', [id, p.startTime, p.endTime, p.reason, a.userId]);
      await audit(tx, a, 'venue.maintenance', 'venue', id, { reason: p.reason });
      tx.afterCommit(() => emit([rooms.ops(a.festivalId), rooms.everyone(a.festivalId)], 'bookings'));
      return m;
    } catch (e) { if (isPg(e, '23P01')) throw conflict('BOOKING_CONFLICT', 'An approved booking or another maintenance window already covers that time'); throw e; }
  });
}, 201));
venueRoutes.delete('/maintenance/:id', allow('admin'), h((req) => {
  const a = me(req); const id = idParam(req);
  return withTx(async (tx) => {
    const m = await tx.one('DELETE FROM venue_maintenance m USING venues v WHERE m.id = $1 AND v.id = m.venue_id AND v.festival_id = $2 RETURNING m.id', [id, a.festivalId]);
    if (!m) throw notFound('Maintenance window');
    await audit(tx, a, 'venue.maintenance_removed', 'venue_maintenance', id);
    tx.afterCommit(() => emit(rooms.everyone(a.festivalId), 'bookings'));
    return m;
  });
}));
