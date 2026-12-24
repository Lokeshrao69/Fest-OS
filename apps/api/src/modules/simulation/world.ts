import type { Role } from '@festos/shared';
import { VENDORS, VENUES } from '../../../../../database/seeds/dataset.ts';
import type { Tx } from '../../database/pool.ts';
import type { Actor } from '../../security/session.ts';
import { createUser } from '../users/service.ts';

export interface Stall { actor: Actor; items: { id: string; name: string; pricePaise: number }[] }
export interface World { festivalId: string; venues: Record<string, string>; checkpoints: Record<string, string>; clubs: Actor[]; stalls: Stall[]; guard: Actor; operator: Actor }

/** A self-contained festival with its own venues, stalls, ledger and synthetic staff. Nothing in it references AURA rows. */
export async function buildWorld(tx: Tx, slug: string, name: string, o: { ownerId?: string; capacity?: Record<string, number>; stalls?: number } = {}): Promise<World> {
  const f = (await tx.one(`INSERT INTO festivals (slug, name, tagline, kind, starts_on, ends_on) VALUES ($1,$2,'Generated data','simulation', (now() AT TIME ZONE 'Asia/Kolkata')::date, (now() AT TIME ZONE 'Asia/Kolkata')::date + 3) RETURNING id`, [slug, name]))!.id as string;
  await tx.q(`INSERT INTO ledger_accounts (festival_id, kind) VALUES ($1,'mock_funding')`, [f]);
  if (o.ownerId) await tx.q(`INSERT INTO festival_memberships (festival_id, user_id, role) VALUES ($1,$2,'admin')`, [f, o.ownerId]);
  const venues: Record<string, string> = {}; const checkpoints: Record<string, string> = {};
  for (const [s, n, desc, loc, area, cat, zone, cap, fac, indoor, su, cl] of VENUES) {
    venues[s] = (await tx.one(`INSERT INTO venues (festival_id, slug, name, description, location, area, category, zone, capacity, has_projector, has_audio, has_mics, has_stage, accessible, is_indoor, bookable, setup_minutes, cleanup_minutes, map_node) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING id`,
      [f, s, n, desc, loc, area, cat, zone, o.capacity?.[s] ?? cap, fac.includes('p'), fac.includes('a'), fac.includes('m'), fac.includes('s'), fac.includes('x'), indoor, !['campus', 'backstage'].includes(s), su, cl, s === 'campus' ? 'gate-north' : s === 'backstage' ? null : s]))!.id;
    checkpoints[s] = (await tx.one('INSERT INTO checkpoints (festival_id, venue_id, name) VALUES ($1,$2,$3) RETURNING id', [f, venues[s], s === 'campus' ? 'North Gate' : `${n} door`]))!.id;
  }
  const clubs: Actor[] = [];
  for (const n of ['Resonance (sim)', 'Binary (sim)']) {
    const id = (await tx.one('INSERT INTO clubs (festival_id, slug, name) VALUES ($1,$2,$3) RETURNING id', [f, n.slice(0, 3).toLowerCase(), n]))!.id as string;
    clubs.push(await synthetic(tx, f, 'club', `${n} lead`, { clubIds: [id] }));
  }
  const stalls: Stall[] = [];
  for (const [s, n, cuisine, code, node, items] of VENDORS.slice(0, o.stalls ?? 5)) {
    const id = (await tx.one('INSERT INTO vendors (festival_id, slug, name, cuisine, stall_code, map_node) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [f, s, n, cuisine, code, node]))!.id as string;
    await tx.q(`INSERT INTO ledger_accounts (festival_id, kind, vendor_id) VALUES ($1,'vendor_proceeds',$2)`, [f, id]);
    const menu = [];
    for (const [title, rupees, cat, veg] of items) menu.push({ id: (await tx.one('INSERT INTO vendor_items (vendor_id, name, category, price_paise, is_veg) VALUES ($1,$2,$3,$4,$5) RETURNING id', [id, title, cat, rupees * 100, !!veg]))!.id as string, name: title as string, pricePaise: rupees * 100 });
    stalls.push({ actor: await synthetic(tx, f, 'vendor', `${n} operator`, { vendorIds: [id] }), items: menu });
  }
  const guard = await synthetic(tx, f, 'security', 'Gate team (sim)');
  await tx.q('INSERT INTO checkpoint_assignments (checkpoint_id, user_id) SELECT id, $2 FROM checkpoints WHERE festival_id=$1', [f, guard.userId]);
  return { festivalId: f, venues, checkpoints, clubs, stalls, guard, operator: await synthetic(tx, f, 'admin', 'Operator (sim)') };
}
let serial = 0;
/** Synthetic accounts have no password, so nobody can sign in as them. */
export async function synthetic(tx: Tx, festivalId: string, role: Role, name: string, link: { clubIds?: string[]; vendorIds?: string[] } = {}): Promise<Actor & { passId: string | null }> {
  const email = `sim-${Date.now().toString(36)}-${++serial}@synthetic.festos.example`;
  const u = await createUser(tx, { email, fullName: name, role, festivalId, passwordHash: null, isSynthetic: true, clubId: link.clubIds?.[0], vendorId: link.vendorIds?.[0] });
  return { userId: u.id, passId: u.passId, sessionId: '', csrfToken: '', name, email, role, festivalId, festivalKind: 'simulation', clubIds: link.clubIds ?? [], vendorIds: link.vendorIds ?? [] };
}
