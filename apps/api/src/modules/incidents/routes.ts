import { Router } from 'express';
import { can, incidentSchema, incidentUpdateSchema } from '@festos/shared';
import { db, withTx } from '../../database/pool.ts';
import { allow, h, idParam, me, parse } from '../../middleware/http.ts';
import { badRequest, notFound } from '../../utilities/errors.ts';
import { activity, audit } from '../audit/service.ts';
import { notify, usersWith } from '../notifications/service.ts';
import { emit, rooms } from '../../realtime/io.ts';

export const incidentRoutes = Router();
/** The festival office sees everything, security sees unassigned and their own, everyone else only what they reported. */
incidentRoutes.get('/', h((req) => {
  const a = me(req);
  return db.q(`SELECT i.id, i.category, i.severity, i.location, i.description, i.status, i.resolution, i.created_at, i.resolved_at, i.venue_id, i.assigned_to, v.name AS venue, ass.full_name AS assignee, CASE WHEN $4 OR $2 = 'security' THEN r.full_name END AS reporter
    FROM incidents i LEFT JOIN venues v ON v.id = i.venue_id LEFT JOIN users r ON r.id = i.reporter_id LEFT JOIN users ass ON ass.id = i.assigned_to
    WHERE i.festival_id = $1 AND ($4 OR i.reporter_id = $3 OR ($2 = 'security' AND (i.assigned_to IS NULL OR i.assigned_to = $3)))
    ORDER BY (i.status = 'resolved'), array_position(ARRAY['critical','high','medium','low'], i.severity), i.created_at DESC LIMIT 200`, [a.festivalId, a.role, a.userId, can(a.role, 'incidents')]);
}));
incidentRoutes.post('/', h((req) => {
  const a = me(req); const p = parse(incidentSchema, req.body);
  return withTx(async (tx) => {
    if (p.venueId && !(await tx.one('SELECT 1 FROM venues WHERE id=$1 AND festival_id=$2', [p.venueId, a.festivalId]))) throw notFound('Venue');
    const i = (await tx.one('INSERT INTO incidents (festival_id, category, severity, venue_id, location, description, reporter_id) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id', [a.festivalId, p.category, p.severity, p.venueId ?? null, p.location, p.description, a.userId]))!;
    const urgent = p.severity === 'high' || p.severity === 'critical';
    await activity(tx, a.festivalId, 'incident', `${p.severity[0].toUpperCase()}${p.severity.slice(1)} ${p.category.replace('_', ' ')} incident reported${p.location ? `: ${p.location}` : ''}`, urgent ? 'bad' : 'warn');
    await notify(tx, a.festivalId, await usersWith(tx, a.festivalId, 'incidents'), { kind: 'incident', title: `${p.severity} incident`, body: p.description.slice(0, 140), link: '/admin/incidents' });
    tx.afterCommit(() => emit([rooms.ops(a.festivalId), rooms.security(a.festivalId)], 'incidents'));
    return i;
  });
}, 201));
incidentRoutes.patch('/:id', allow('incidents', 'security'), h((req) => {
  const a = me(req); const id = idParam(req); const p = parse(incidentUpdateSchema, req.body);
  return withTx(async (tx) => {
    const i = await tx.one('SELECT * FROM incidents WHERE id=$1 AND festival_id=$2 FOR UPDATE', [id, a.festivalId]);
    if (!i || (a.role === 'security' && i.assignedTo && i.assignedTo !== a.userId)) throw notFound('Incident');
    const assignee = p.assignedTo && (await tx.one('SELECT role FROM festival_memberships WHERE festival_id=$1 AND user_id=$2', [a.festivalId, p.assignedTo]))?.role;
    if (p.assignedTo && assignee !== 'security' && !(assignee && can(assignee, 'incidents'))) throw badRequest('Assign to the festival office or a security member');
    const status = p.status ?? i.status;
    if (status === 'resolved' && !(p.resolution || i.resolution)) throw badRequest('Describe how it was resolved');
    await tx.q(`UPDATE incidents SET status=$2, assigned_to=$3, resolution=$4, resolved_at = CASE WHEN $2 = 'resolved' THEN coalesce(resolved_at, now()) END WHERE id=$1`, [id, status, p.assignedTo === undefined ? i.assignedTo : p.assignedTo, p.resolution ?? i.resolution]);
    if (p.assignedTo && p.assignedTo !== i.assignedTo) await notify(tx, a.festivalId, [p.assignedTo], { kind: 'incident', title: 'Incident assigned to you', body: i.description.slice(0, 140), link: assignee === 'security' ? '/security/incidents' : '/admin/incidents' });
    if (status === 'resolved' && i.status !== 'resolved') {
      await activity(tx, a.festivalId, 'incident', `Incident resolved${i.location ? `: ${i.location}` : ''}`, 'good');
      if (i.reporterId) await notify(tx, a.festivalId, [i.reporterId], { kind: 'incident', title: 'Your report was resolved', body: p.resolution ?? '' });
    }
    await audit(tx, a, 'incident.update', 'incident', id, { status, assignedTo: p.assignedTo });
    tx.afterCommit(() => emit([rooms.ops(a.festivalId), rooms.security(a.festivalId)], 'incidents'));
    return { id, status };
  });
}));
