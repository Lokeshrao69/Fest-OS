import { Router } from 'express';
import { ROLE_LABEL, bstSchema } from '@festos/shared';
import { db, withTx } from '../../database/pool.ts';
import { allow, h, me, parse } from '../../middleware/http.ts';
import { activity, audit } from '../audit/service.ts';
import { emit, rooms } from '../../realtime/io.ts';

export const bstRoutes = Router();
/** A report counts for 12 hours, so last night's delay never shows on a new day. Booked times are not changed. */
bstRoutes.get('/', h(async (req) => {
  const f = me(req).festivalId;
  const b = (await db.one(`SELECT CASE WHEN bst_set_at > now() - interval '12 hours' THEN bst_minutes END AS minutes, bst_set_at AS set_at, bst_set_by AS set_by FROM festivals WHERE id = $1`, [f]))!;
  const next = await db.one(`SELECT id, title, start_time, start_time + make_interval(mins => $2) AS expected_at FROM events
    WHERE festival_id = $1 AND category = 'Music' AND status = 'scheduled' AND start_time + make_interval(mins => $2) > now() AND start_time < now() + interval '12 hours' ORDER BY start_time LIMIT 1`, [f, b.minutes ?? 0]);
  return { minutes: b.minutes, setAt: b.minutes === null ? null : b.setAt, setBy: b.minutes === null ? null : b.setBy, next };
}));
bstRoutes.put('/', allow('bst'), h((req) => {
  const a = me(req); const { minutes } = parse(bstSchema, req.body);
  return withTx(async (tx) => {
    const by = a.role !== 'club' ? ROLE_LABEL[a.role] : (await tx.one('SELECT name FROM clubs WHERE id = ANY($1) AND festival_id = $2 ORDER BY name LIMIT 1', [a.clubIds, a.festivalId]))?.name ?? ROLE_LABEL.club;
    await tx.q('UPDATE festivals SET bst_minutes = $2, bst_set_at = now(), bst_set_by = $3 WHERE id = $1', [a.festivalId, minutes, by]);
    await audit(tx, a, 'festival.bst', 'festival', a.festivalId, { minutes });
    await activity(tx, a.festivalId, 'schedule', minutes ? `BST +${minutes} min, set by ${by}` : `BST on time, set by ${by}`, minutes ? 'warn' : 'good');
    tx.afterCommit(() => { emit(rooms.everyone(a.festivalId), 'bst'); emit(rooms.ops(a.festivalId), 'overview'); });
    return { minutes };
  });
}));
