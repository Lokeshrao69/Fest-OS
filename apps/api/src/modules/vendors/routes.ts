import { Router } from 'express';
import { z } from 'zod';
import { estimateQueue, itemSchema, stallSchema } from '@festos/shared';
import { db, withTx, type Db } from '../../database/pool.ts';
import { allow, h, idParam, me, pageOf, parse } from '../../middleware/http.ts';
import { notFound } from '../../utilities/errors.ts';
import { audit } from '../audit/service.ts';
import { stallOf } from '../payments/service.ts';
import { emit, rooms } from '../../realtime/io.ts';

/** Public stall list, including the queue estimate or the reason there is none. */
export async function stalls(d: Db, festivalId: string) {
  const rows = await d.q(`SELECT v.id, v.name, v.description, v.cuisine, v.stall_code, v.status, v.map_node, v.queue_people, v.queue_updated_at,
      (SELECT count(*) FROM payments p WHERE p.vendor_id = v.id AND p.created_at > now() - interval '15 minutes') AS recent,
      (SELECT coalesce(json_agg(json_build_object('id', i.id, 'name', i.name, 'category', i.category, 'pricePaise', i.price_paise, 'isVeg', i.is_veg, 'available', i.available) ORDER BY i.category, i.name), '[]') FROM vendor_items i WHERE i.vendor_id = v.id AND NOT i.archived) AS items
    FROM vendors v WHERE v.festival_id = $1 AND v.status <> 'suspended' ORDER BY v.stall_code`, [festivalId]);
  return rows.map(({ recent, ...v }) => ({ ...v, queue: v.status === 'open' ? estimateQueue({ reportedPeople: v.queuePeople, reportedAt: v.queueUpdatedAt ? +new Date(v.queueUpdatedAt) : null, completionsLast15Min: recent, now: Date.now() }) : { status: 'insufficient', reason: 'Stall is closed' } }));
}
export const vendorRoutes = Router();
vendorRoutes.get('/stalls', h((req) => stalls(db, me(req).festivalId)));
vendorRoutes.use('/me', allow('vendor'));
vendorRoutes.get('/me', h(async (req) => (await db.one('SELECT v.*, a.balance_paise AS proceeds_paise FROM vendors v JOIN ledger_accounts a ON a.vendor_id = v.id WHERE v.id = $1', [stallOf(me(req))]))));
vendorRoutes.put('/me', h(async (req) => {
  const a = me(req); const s = parse(stallSchema, req.body);
  const v = await db.one(`UPDATE vendors SET name=$2, description=$3, cuisine=$4, status = CASE WHEN status='suspended' THEN status ELSE $5 END WHERE id=$1 RETURNING id, status`, [stallOf(a), s.name, s.description, s.cuisine, s.status]);
  emit(rooms.everyone(a.festivalId), 'stalls'); return v;
}));
vendorRoutes.post('/me/queue', h(async (req) => {
  const a = me(req); const { people } = parse(z.object({ people: z.int().min(0).max(500) }), req.body);
  await db.q('UPDATE vendors SET queue_people=$2, queue_updated_at=now() WHERE id=$1', [stallOf(a), people]);
  emit(rooms.everyone(a.festivalId), 'stalls'); return { people };
}));
vendorRoutes.get('/me/items', h((req) => db.q('SELECT id, name, category, price_paise, is_veg, available FROM vendor_items WHERE vendor_id=$1 AND NOT archived ORDER BY category, name', [stallOf(me(req))])));
vendorRoutes.post('/me/items', h(async (req) => { const a = me(req); const i = parse(itemSchema, req.body); const r = await db.one(`INSERT INTO vendor_items (vendor_id, name, category, price_paise, is_veg, available) VALUES ($1,$2,$3,$4,$5,$6)
  ON CONFLICT (vendor_id, name) DO UPDATE SET category=excluded.category, price_paise=excluded.price_paise, is_veg=excluded.is_veg, available=excluded.available, archived=false WHERE vendor_items.archived RETURNING id`, [stallOf(a), i.name, i.category, i.pricePaise, i.isVeg, i.available]); if (!r) throw Object.assign(new Error('duplicate'), { code: '23505' }); emit(rooms.everyone(a.festivalId), 'stalls'); return r; }, 201));
vendorRoutes.put('/me/items/:id', h(async (req) => { const a = me(req); const i = parse(itemSchema, req.body); const r = await db.one('UPDATE vendor_items SET name=$3, category=$4, price_paise=$5, is_veg=$6, available=$7 WHERE id=$1 AND vendor_id=$2 AND NOT archived RETURNING id', [idParam(req), stallOf(a), i.name, i.category, i.pricePaise, i.isVeg, i.available]); if (!r) throw notFound('Item'); emit(rooms.everyone(a.festivalId), 'stalls'); return r; }));
vendorRoutes.delete('/me/items/:id', h(async (req) => { const a = me(req); const r = await db.one('UPDATE vendor_items SET archived=true, available=false WHERE id=$1 AND vendor_id=$2 RETURNING id', [idParam(req), stallOf(a)]); if (!r) throw notFound('Item'); emit(rooms.everyone(a.festivalId), 'stalls'); return r; }));
vendorRoutes.get('/me/orders', h((req) => { const p = pageOf(req); return db.q(`SELECT o.id, o.total_paise, o.status, o.created_at, o.paid_at, r.code, CASE WHEN r.status IN ('awaiting','authorised') AND r.expires_at < now() THEN 'expired' ELSE r.status END AS request_status, p.id AS payment_id, p.refunded_paise, split_part(u.full_name, ' ', 1) AS payer,
    (SELECT string_agg(i.quantity || ' x ' || i.name, ', ') FROM order_items i WHERE i.order_id = o.id) AS summary, count(*) OVER () AS total
  FROM orders o JOIN payment_requests r ON r.order_id = o.id LEFT JOIN payments p ON p.order_id = o.id LEFT JOIN users u ON u.id = p.payer_id WHERE o.vendor_id = $1 ORDER BY o.created_at DESC, o.id LIMIT $2 OFFSET $3`, [stallOf(me(req)), p.limit, p.offset]); }));
vendorRoutes.get('/me/rejections', h((req) => db.q(`SELECT id, outcome, created_at FROM redemption_attempts WHERE vendor_id = $1 AND outcome NOT IN ('success','replayed_original') ORDER BY id DESC LIMIT 50`, [stallOf(me(req))])));
vendorRoutes.get('/me/analytics', h(async (req) => {
  const a = me(req); const v = stallOf(a);
  const [totals, byHour, topItems, byDay] = await Promise.all([
    db.one(`SELECT count(*) AS orders, coalesce(sum(amount_paise),0) AS gross_paise, coalesce(sum(refunded_paise),0) AS refunded_paise, count(DISTINCT payer_id) AS customers,
        coalesce(sum(amount_paise) FILTER (WHERE (p.created_at AT TIME ZONE f.timezone)::date = (now() AT TIME ZONE f.timezone)::date),0) AS today_paise FROM payments p JOIN festivals f ON f.id = p.festival_id WHERE vendor_id=$1`, [v]),
    db.q(`SELECT extract(hour FROM p.created_at AT TIME ZONE f.timezone)::int AS hour, count(*) AS orders, sum(amount_paise) AS paise FROM payments p JOIN festivals f ON f.id = p.festival_id WHERE vendor_id=$1 GROUP BY 1 ORDER BY 1`, [v]),
    db.q(`SELECT i.name, sum(i.quantity) AS sold, sum(i.quantity * i.unit_price_paise) AS paise FROM order_items i JOIN orders o ON o.id = i.order_id WHERE o.vendor_id=$1 AND o.status='paid' GROUP BY i.name ORDER BY paise DESC LIMIT 8`, [v]),
    db.q(`SELECT to_char(p.created_at AT TIME ZONE f.timezone, 'YYYY-MM-DD') AS day, sum(amount_paise) AS paise, sum(refunded_paise) AS refunded, count(*) AS orders FROM payments p JOIN festivals f ON f.id = p.festival_id WHERE vendor_id=$1 GROUP BY 1 ORDER BY 1`, [v]),
  ]);
  return { totals, byHour, topItems, byDay };
}));

// ───────── Administration ─────────
vendorRoutes.get('/', allow('money'), h((req) => db.q(`SELECT v.*, a.balance_paise AS proceeds_paise, (SELECT count(*) FROM payments p WHERE p.vendor_id = v.id) AS sales, (SELECT string_agg(u.full_name, ', ') FROM vendor_members m JOIN users u ON u.id = m.user_id WHERE m.vendor_id = v.id) AS operators FROM vendors v JOIN ledger_accounts a ON a.vendor_id = v.id WHERE v.festival_id = $1 ORDER BY v.stall_code`, [me(req).festivalId])));
vendorRoutes.post('/', allow('money'), h((req) => {
  const a = me(req); const s = parse(z.object({ name: z.string().trim().min(2).max(80), cuisine: z.string().trim().max(60).default(''), stallCode: z.string().trim().min(1).max(8) }), req.body);
  return withTx(async (tx) => {
    const v = (await tx.one(`INSERT INTO vendors (festival_id, slug, name, cuisine, stall_code, status) VALUES ($1,$2,$3,$4,$5,'closed') RETURNING id`, [a.festivalId, `${s.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`, s.name, s.cuisine, s.stallCode]))!;
    await tx.q(`INSERT INTO ledger_accounts (festival_id, kind, vendor_id) VALUES ($1,'vendor_proceeds',$2)`, [a.festivalId, v.id]);
    await audit(tx, a, 'vendor.create', 'vendor', v.id, { name: s.name });
    tx.afterCommit(() => emit(rooms.everyone(a.festivalId), 'stalls')); return v;
  });
}, 201));
vendorRoutes.post('/:id/status', allow('money'), h((req) => {
  const a = me(req); const id = idParam(req); const { status } = parse(z.object({ status: z.enum(['open', 'closed', 'suspended']) }), req.body);
  return withTx(async (tx) => {
    const v = await tx.one('UPDATE vendors SET status=$3 WHERE id=$1 AND festival_id=$2 RETURNING id', [id, a.festivalId, status]);
    if (!v) throw notFound('Vendor');
    await audit(tx, a, 'vendor.status', 'vendor', id, { status });
    tx.afterCommit(() => emit(rooms.everyone(a.festivalId), 'stalls')); return v;
  });
}));
