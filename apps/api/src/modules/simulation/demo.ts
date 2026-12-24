import { seedAura, type SeedOptions } from '../../../../../database/seeds/dataset.ts';
import { env } from '../../config/env.ts';
import { db, withTx, type Tx } from '../../database/pool.ts';
import { hashPassword } from '../../security/passwords.ts';
import type { Actor } from '../../security/session.ts';
import { conflict } from '../../utilities/errors.ts';
import { stopEngine } from './engine.ts';

/**
 * Deletes one demo or simulation festival and the accounts that exist only for it. Production festivals are refused
 * here and again by database triggers. The setting is transaction-local and names exactly one festival.
 */
export async function purgeFestival(tx: Tx, id: string) {
  const f = await tx.one('SELECT kind FROM festivals WHERE id=$1 FOR UPDATE', [id]);
  if (!f) return;
  if (f.kind === 'production') throw conflict('PROTECTED', 'Production festivals cannot be reset');
  await tx.q(`SELECT set_config('festos.purge_festival', $1, true)`, [id]);
  const only = (await tx.q('SELECT user_id FROM festival_memberships m WHERE festival_id=$1 AND NOT EXISTS (SELECT 1 FROM festival_memberships o WHERE o.user_id=m.user_id AND o.festival_id<>$1)', [id])).map((r) => r.userId);
  await tx.q('DELETE FROM festivals WHERE id=$1', [id]);
  await tx.q('DELETE FROM users WHERE id = ANY($1)', [only]);
}
export const defaultStart = () => new Date(Date.now() - 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
export async function seedDemo(opts: Partial<SeedOptions> = {}) {
  const passwordHash = await hashPassword(env.DEMO_PASSWORD);
  return withTx(async (tx) => {
    await tx.q('SET LOCAL statement_timeout = 0');
    for (const s of await tx.q(`SELECT id FROM festivals WHERE kind='simulation'`)) await purgeFestival(tx, s.id);
    const old = await tx.one(`SELECT id, kind FROM festivals WHERE slug='aura'`);
    if (old) await purgeFestival(tx, old.id);
    return seedAura(tx, { passwordHash, startsOn: defaultStart(), attendees: 260, payments: 320, ...opts });
  });
}
/** Restores the demonstration festival to its starting state. Every session ends, including the caller's. */
export async function resetDemo(a: Actor) {
  if (a.festivalKind !== 'demo') throw conflict('PROTECTED', 'Only the demonstration festival can be reset');
  await stopEngine();
  await seedDemo();
  await db.q('ANALYZE');
  return { ok: true };
}
