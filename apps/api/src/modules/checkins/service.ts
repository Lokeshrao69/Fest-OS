import { SINGLE_ENTRY_PASSES, SINGLE_ENTRY_ZONES, can, occupancyLevel, SCAN_RESULTS, type ScanResult, type Zone } from '@festos/shared';
import { db, withTx } from '../../database/pool.ts';
import type { Actor } from '../../security/session.ts';
import { readPassCredential } from '../../security/tokens.ts';
import { notFound } from '../../utilities/errors.ts';
import { activity } from '../audit/service.ts';
import { notify, usersWith } from '../notifications/service.ts';
import { emit, rooms } from '../../realtime/io.ts';

export interface ScanOutcome { result: ScanResult; ok: boolean; message: string; holder: string | null; passType: string | null; access: Zone[] | null; venue: string; occupancy: number; capacity: number; since: Date | null }
/**
 * Admission policy
 *  - Passes are scanned only at the five entry points. A pass opens the ones listed in passes.zones, read on every scan,
 *    so a change of access applies at once and the QR code stays the same.
 *  - An audience pass opens each stage (Auditorium, Library Lawns, Pit) once per fest day, so a pass cannot be passed back
 *    over the fence. Going from the pit straight back to the lawns is a return, not a new entry. Staff can allow one more.
 *  - The pit and backstage count separately from the lawns and the auditorium.
 *  - Capacity is venue-specific. Event registration limits are separate and enforced when registering.
 *  - A pass can be on campus once and inside one venue once. Entering venue B while still counted in venue A moves the
 *    person (A -1, B +1), because people often leave without scanning out. Leaving campus also leaves any venue.
 *  - The pass row lock serialises scans of one pass; venue row locks (by id) serialise admissions to one venue.
 */
export const scan = (a: Actor, input: { credential: string; checkpointId: string }, direction: 'in' | 'out') => withTx(async (tx): Promise<ScanOutcome> => {
  const cp = await tx.one(`SELECT c.id, c.name AS checkpoint, v.id AS venue_id, v.name AS venue, v.zone, v.category, f.timezone, f.amber_pct, f.red_pct FROM checkpoints c JOIN venues v ON v.id = c.venue_id JOIN festivals f ON f.id = c.festival_id
    WHERE c.id = $1 AND c.festival_id = $2 AND v.zone IS NOT NULL AND ($3 OR EXISTS (SELECT 1 FROM checkpoint_assignments x WHERE x.checkpoint_id = c.id AND x.user_id = $4))`, [input.checkpointId, a.festivalId, can(a.role, 'fest'), a.userId]);
  if (!cp) throw notFound('Assigned checkpoint');
  const layer = cp.category === 'gate' ? 'campus' : 'venue';
  const cred = readPassCredential(input.credential);
  const pass = cred && await tx.one(`SELECT *, now() >= valid_until AS expired, now() < valid_from AS early FROM passes WHERE id = $1 AND festival_id = $2 FOR UPDATE`, [cred.passId, a.festivalId]);

  const decide = async (): Promise<{ result: ScanResult; since?: Date; occupancy?: number; capacity?: number }> => {
    if (!pass) return { result: 'invalid' };
    const inside = await tx.q('SELECT a.id, a.venue_id, a.layer, a.entered_at, v.zone FROM admissions a JOIN venues v ON v.id = a.venue_id WHERE a.pass_id = $1 AND a.exited_at IS NULL', [pass.id]);
    const current = inside.find((x) => x.layer === layer);
    if (direction === 'in') {
      if (pass.status === 'revoked' || pass.credentialVersion !== cred!.version) return { result: 'revoked' };
      if (pass.expired) return { result: 'expired' };
      if (pass.early) return { result: 'not_yet_valid' };
      if (!pass.zones.includes(cp.zone)) return { result: 'wrong_zone' };
      if (current && current.venueId === cp.venueId) return { result: 'already_inside', since: current.enteredAt };
      const returning = cp.zone === 'lawns' && current?.zone === 'pit';
      if (!returning && SINGLE_ENTRY_ZONES.includes(cp.zone) && SINGLE_ENTRY_PASSES.includes(pass.passType)) {
        const used = await tx.one('SELECT max(entered_at) AS at FROM admissions WHERE pass_id = $1 AND venue_id = $2 AND NOT readmit AND fest_day(entered_at, $3) = fest_day(now(), $3)', [pass.id, cp.venueId, cp.timezone]);
        if (used?.at) return { result: 'already_used', since: used.at };
      }
    } else if (!current || current.venueId !== cp.venueId) return { result: 'not_inside' }; // Leaving is always allowed, even on a revoked pass.
    const leaving = direction === 'in' ? (current ? [current] : []) : layer === 'campus' ? inside : current ? [current] : [];
    const venues = await tx.q('SELECT id, occupancy, capacity, admissions_paused, status FROM venues WHERE id = ANY($1) ORDER BY id FOR UPDATE', [[cp.venueId, ...leaving.map((l) => l.venueId)]]);
    const target = venues.find((v) => v.id === cp.venueId)!;
    if (direction === 'in') {
      if (target.admissionsPaused || target.status !== 'available') return { result: 'paused' };
      if (target.occupancy >= target.capacity) return { result: 'at_capacity' };
    }
    for (const l of leaving) {
      await tx.q(`UPDATE admissions SET exited_at = now(), exit_reason = $2 WHERE id = $1`, [l.id, direction === 'out' && l.venueId === cp.venueId ? 'scan' : 'transfer']);
      await tx.q('UPDATE venues SET occupancy = occupancy - 1 WHERE id = $1', [l.venueId]);
    }
    if (direction === 'in') {
      await tx.q('INSERT INTO admissions (festival_id, pass_id, venue_id, layer) VALUES ($1,$2,$3,$4)', [a.festivalId, pass.id, cp.venueId, layer]);
      await tx.q('UPDATE venues SET occupancy = occupancy + 1 WHERE id = $1', [cp.venueId]);
    }
    return { result: direction === 'in' ? 'approved' : 'exit_recorded', occupancy: target.occupancy + (direction === 'in' ? 1 : -1), capacity: target.capacity };
  };
  const d = await decide();
  const v = (await tx.one('SELECT occupancy, capacity FROM venues WHERE id = $1', [cp.venueId]))!;
  const ok = d.result === 'approved' || d.result === 'exit_recorded';
  await tx.q('INSERT INTO scans (festival_id, pass_id, checkpoint_id, venue_id, scanner_id, direction, result, occupancy_after) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [a.festivalId, pass?.id ?? null, cp.id, cp.venueId, a.userId, direction, d.result, v.occupancy]);
  if (d.result === 'approved') {
    if (pass!.guestId) await activity(tx, a.festivalId, 'guest', `${pass!.holderName} (${pass!.passType}) checked in at ${cp.venue}`, 'good');
    else await activity(tx, a.festivalId, 'entry', `Entry at ${cp.venue}`);
    const before = occupancyLevel(v.occupancy - 1, v.capacity, cp.amberPct, cp.redPct); const after = occupancyLevel(v.occupancy, v.capacity, cp.amberPct, cp.redPct);
    if (before !== after) {
      const pct = Math.round((v.occupancy / v.capacity) * 100);
      await activity(tx, a.festivalId, 'capacity', `${cp.venue} at ${pct}% of capacity`, after === 'red' ? 'bad' : 'warn');
      await notify(tx, a.festivalId, await usersWith(tx, a.festivalId, 'fest'), { kind: 'capacity', title: after === 'red' ? 'Capacity warning' : 'Venue filling up', body: `${cp.venue}: ${v.occupancy} of ${v.capacity}`, link: '/admin/fest' });
    }
  } else if (['invalid', 'revoked', 'expired'].includes(d.result)) await activity(tx, a.festivalId, 'security', `${SCAN_RESULTS[d.result]} at ${cp.checkpoint}`, 'bad');
  tx.afterCommit(() => { emit([rooms.ops(a.festivalId), rooms.security(a.festivalId)], 'scans'); if (ok) emit(rooms.everyone(a.festivalId), 'occupancy'); if (ok && pass!.userId) emit(rooms.user(pass!.userId), 'passes'); });
  return { result: d.result, ok, message: SCAN_RESULTS[d.result], holder: pass?.holderName ?? null, passType: pass?.passType ?? null, access: pass?.zones ?? null, venue: cp.venue, occupancy: v.occupancy, capacity: v.capacity, since: d.since ?? null };
});
export const checkpoints = (a: Actor) => db.q(`SELECT c.id, c.name, v.name AS venue, v.id AS venue_id, v.occupancy, v.capacity, v.admissions_paused, v.zone FROM checkpoints c JOIN venues v ON v.id = c.venue_id WHERE c.festival_id = $1 AND v.zone IS NOT NULL AND ($2 OR EXISTS (SELECT 1 FROM checkpoint_assignments x WHERE x.checkpoint_id = c.id AND x.user_id = $3)) ORDER BY (v.category = 'gate') DESC, c.name`, [a.festivalId, can(a.role, 'fest'), a.userId]);
export const recentScans = (a: Actor) => db.q(`SELECT s.id, s.direction, s.result, s.created_at, s.occupancy_after, c.name AS checkpoint, p.holder_name AS holder, p.pass_type FROM scans s JOIN checkpoints c ON c.id = s.checkpoint_id LEFT JOIN passes p ON p.id = s.pass_id WHERE s.festival_id = $1 AND ($2 OR s.scanner_id = $3) ORDER BY s.id DESC LIMIT 60`, [a.festivalId, can(a.role, 'fest'), a.userId]);
