import { registerSchema, festivalSchema, ZONE_LABEL } from '@festos/shared';
import { z } from 'zod';
import { bookable, mapNode, VENUES } from '../../../../../database/seeds/dataset.ts';
import { withTx } from '../../database/pool.ts';
import { hashPassword } from '../../security/passwords.ts';
import { conflict } from '../../utilities/errors.ts';
import { audit } from '../audit/service.ts';
import { createUser } from '../users/service.ts';

export const newFestivalSchema = z.object({
  name: festivalSchema.shape.name, tagline: z.string().trim().max(160).default(''), startsOn: z.iso.date(), endsOn: z.iso.date(),
  campusCapacity: z.coerce.number().int().min(1).max(50_000),
  adminName: registerSchema.shape.fullName, adminEmail: registerSchema.shape.email, adminPassword: registerSchema.shape.password,
}).refine((f) => f.endsOn >= f.startsOn, { path: ['endsOn'], message: 'End date is before the start date' });

/** Creates a real festival with its first administrator and the five entry points. Everything else is added in the app. */
export async function createFestival(p: z.output<typeof newFestivalSchema>) {
  const passwordHash = await hashPassword(p.adminPassword);
  return withTx(async (tx) => {
    await tx.q('SELECT pg_advisory_xact_lock(727002)');
    // Public pages show one festival per deployment, so a second one would be invisible.
    if (await tx.one(`SELECT 1 FROM festivals WHERE kind <> 'simulation'`)) throw conflict('FESTIVAL_EXISTS', 'This database already holds a festival');
    const slug = p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'festival';
    const festivalId = (await tx.one(`INSERT INTO festivals (slug, name, tagline, kind, starts_on, ends_on) VALUES ($1,$2,$3,'production',$4,$5) RETURNING id`, [slug, p.name, p.tagline, p.startsOn, p.endsOn]))!.id as string;
    await tx.q(`INSERT INTO ledger_accounts (festival_id, kind) VALUES ($1,'mock_funding')`, [festivalId]);
    for (const v of VENUES) {
      const zone = v[6]; if (!zone) continue;
      const id = (await tx.one(`INSERT INTO venues (festival_id, slug, name, description, location, area, category, zone, capacity, bookable, is_indoor, setup_minutes, cleanup_minutes, map_node) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
        [festivalId, v[0], v[1], v[2], v[3], v[4], v[5], zone, zone === 'campus' ? p.campusCapacity : v[7], bookable(v[0]), v[9], v[10], v[11], mapNode(v[0])]))!.id;
      await tx.q('INSERT INTO checkpoints (festival_id, venue_id, name) VALUES ($1,$2,$3)', [festivalId, id, ZONE_LABEL[zone]]);
    }
    const admin = await createUser(tx, { email: p.adminEmail, fullName: p.adminName, passwordHash, role: 'admin', festivalId });
    await audit(tx, { userId: admin.id, festivalId }, 'festival.create', 'festival', festivalId, { name: p.name });
    return { festivalId, adminId: admin.id };
  });
}
