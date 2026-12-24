import { formatPaise, SCENARIOS, SIM_LIMITS, type simulationSchema } from '@festos/shared';
import type { z } from 'zod';
import { FIRST, LAST, rng, type Rng } from '../../../../../database/seeds/names.ts';
import { db, withTx } from '../../database/pool.ts';
import { passCredential, randomToken } from '../../security/tokens.ts';
import type { Actor } from '../../security/session.ts';
import { AppError, conflict, notFound } from '../../utilities/errors.ts';
import { log } from '../../utilities/logger.ts';
import { audit } from '../audit/service.ts';
import { approveBooking, createBooking, rejectBooking } from '../bookings/service.ts';
import { scan } from '../checkins/service.ts';
import { createGuest, invite, respondByToken } from '../guests/service.ts';
import { authorise, createOrder, redeem } from '../payments/service.ts';
import { settleTopup, startTopup } from '../wallet/service.ts';
import { emit, rooms } from '../../realtime/io.ts';
import { buildWorld, synthetic, type World } from './world.ts';
import { purgeFestival } from './demo.ts';

type Input = z.output<typeof simulationSchema>;
interface Person { actor: Actor & { passId: string | null }; balance: number; onCampus: boolean; venue: string | null; seen: Set<string> }
interface Run { id: string; input: Input; owner: Actor; world: World; r: Rng; people: Person[]; tick: number; timer?: NodeJS.Timeout; busy: Promise<void>; state: 'running' | 'paused' | 'ended'; stats: Record<string, number>; log: { at: string; text: string; tone: string }[]; failures: number; day: number }
/** One run at a time, driven by this process. Every action calls the same service functions the API uses. */
let run: Run | null = null;

const bump = (x: Run, k: string, n = 1) => { x.stats[k] = (x.stats[k] ?? 0) + n; };
const say = (x: Run, text: string, tone = 'info') => { x.log.unshift({ at: new Date().toISOString(), text, tone }); x.log.length = Math.min(x.log.length, 60); };
const code = (e: unknown) => { if (e instanceof AppError) return e.code; throw e; };

type Op = 'arrive' | 'order' | 'move' | 'leave' | 'booking' | 'conflict' | 'duplicate' | 'network' | 'guest' | 'incident' | 'queue' | 'fill';
const MIX: Record<string, Partial<Record<Op, number>>> = {
  normal: { arrive: 28, order: 30, move: 20, leave: 6, booking: 6, queue: 4, incident: 1, guest: 2 },
  food_rush: { arrive: 18, order: 66, queue: 10, move: 5, incident: 1 },
  auditorium_capacity: { fill: 88, order: 8, leave: 4 },
  booking_conflict: { conflict: 60, booking: 25, arrive: 15 },
  duplicate_qr: { duplicate: 70, arrive: 25, order: 5 },
  network_recovery: { network: 70, arrive: 25, order: 5 },
  performer_arrival: { guest: 55, arrive: 30, move: 15 },
};
async function person(x: Run): Promise<Person | null> {
  if (x.people.length >= SIM_LIMITS.maxAttendees) return null;
  const actor = await withTx((tx) => synthetic(tx, x.world.festivalId, 'attendee', `${x.r.pick(FIRST)} ${x.r.pick(LAST)}`));
  const p: Person = { actor, balance: 0, onCampus: false, venue: null, seen: new Set() };
  x.people.push(p); bump(x, 'registrations');
  return p;
}
async function fund(x: Run, p: Person, paise: number) {
  const t = await startTopup(p.actor, paise, `sim-${randomToken().slice(0, 24)}`);
  await settleTopup(p.actor, t.id, 'success'); p.balance += paise; bump(x, 'topups');
}
const scanAt = (x: Run, passId: string, venue: string, dir: 'in' | 'out') => scan(x.world.guard, { credential: passCredential(passId, 1), checkpointId: x.world.checkpoints[venue] }, dir);
async function authorisedOrder(x: Run) {
  const p = x.people.length ? x.r.pick(x.people) : await person(x);
  if (!p) return null;
  const stall = x.r.pick(x.world.stalls); const item = x.r.pick(stall.items); const quantity = x.r.int(1, 2); const total = item.pricePaise * quantity;
  if (p.balance < total) await fund(x, p, x.r.pick([25_000, 50_000]));
  const o = await createOrder(stall.actor, [{ itemId: item.id, quantity }], `sim-${randomToken().slice(0, 24)}`);
  const { token } = await authorise(p.actor, o.requestId);
  return { p, stall, item, total, input: { token, orderId: o.orderId, amountPaise: total } };
}
const key = () => `sim-${randomToken().slice(0, 24)}`;
const slot = (x: Run) => { x.day = (x.day + 1) % 40; const start = new Date(Date.now() + 86_400_000 + x.day * 7_200_000 * 2); start.setMinutes(0, 0, 0); return { startTime: start.toISOString(), endTime: new Date(+start + 7_200_000).toISOString() }; };
const request = (x: Run, club: Actor, title: string, s: { startTime: string; endTime: string }) => createBooking(club, { venueId: x.world.venues['main-auditorium'], title, purpose: 'Simulated request', category: 'Music', ...s, headcount: 40, needsProjector: false, needsAudio: true, needsMics: false, needsStage: false, needsAccessible: false, equipmentNotes: '', notes: '', setupMinutes: 0, cleanupMinutes: 0, asDraft: false });

const OPS: Record<Op, (x: Run) => Promise<void>> = {
  async arrive(x) {
    const p = await person(x); if (!p) return;
    await fund(x, p, x.r.pick([25_000, 50_000]));
    const s = await scanAt(x, p.actor.passId!, 'campus', 'in'); if (s.ok) { p.onCampus = true; bump(x, 'entries'); }
  },
  async fill(x) {
    const p = await person(x); if (!p) return;
    const s = await scanAt(x, p.actor.passId!, 'main-auditorium', 'in');
    if (s.ok) { p.venue = 'main-auditorium'; p.seen.add('main-auditorium'); bump(x, 'entries'); if (s.occupancy === s.capacity) say(x, `Main Auditorium is full at ${s.capacity}`, 'bad'); }
    else { bump(x, 'admissionsRefused'); say(x, `Entry refused: ${s.message.toLowerCase()} (${s.occupancy}/${s.capacity})`, 'warn'); }
  },
  async order(x) {
    const o = await authorisedOrder(x); if (!o) return;
    await redeem(o.stall.actor, o.input, key()); o.p.balance -= o.total; bump(x, 'payments'); bump(x, 'salesPaise', o.total);
  },
  async duplicate(x) {
    const o = await authorisedOrder(x); if (!o) return;
    const n = x.r.int(2, 5);
    const results = await Promise.allSettled(Array.from({ length: n }, () => redeem(o.stall.actor, o.input, key())));
    const won = results.filter((q) => q.status === 'fulfilled').length;
    results.forEach((q) => { if (q.status === 'rejected') code(q.reason); });
    if (won !== 1) throw new Error(`duplicate redemption produced ${won} charges`);
    o.p.balance -= o.total; bump(x, 'payments'); bump(x, 'salesPaise', o.total); bump(x, 'duplicatesBlocked', n - 1);
    say(x, `${n} simultaneous scans of one ${formatPaise(o.total)} code: 1 charged, ${n - 1} blocked`, 'good');
  },
  async network(x) {
    const o = await authorisedOrder(x); if (!o) return;
    const k = key();
    const first = await redeem(o.stall.actor, o.input, k);           // committed, but pretend the reply never arrived
    const retry = await redeem(o.stall.actor, o.input, k);           // terminal retries with the same key
    if (!retry.replayed || retry.paymentId !== first.paymentId) throw new Error('retry did not return the original payment');
    o.p.balance -= o.total; bump(x, 'payments'); bump(x, 'salesPaise', o.total); bump(x, 'recovered');
    say(x, `Reply lost after a ${formatPaise(o.total)} payment. Retry returned the original receipt, no second charge.`, 'good');
  },
  async move(x) {
    const p = x.people.length ? x.r.pick(x.people) : null; if (!p) return;
    const open = ['library-lawns', 'library-lawns', 'main-auditorium'].filter((v) => !p.seen.has(v)); if (!open.length) return; // each stage admits a pass once a day
    const v = x.r.pick(open);
    const s = await scanAt(x, p.actor.passId!, v, 'in'); if (s.ok) { p.venue = v; p.seen.add(v); bump(x, 'entries'); } else bump(x, 'admissionsRefused');
  },
  async leave(x) {
    const p = x.people.find((q) => q.venue || q.onCampus); if (!p) return;
    const s = await scanAt(x, p.actor.passId!, p.venue ?? 'campus', 'out'); if (s.ok) { if (p.venue) p.venue = null; else p.onCampus = false; bump(x, 'exits'); }
  },
  async booking(x) {
    const b = await request(x, x.r.pick(x.world.clubs), 'Simulated rehearsal', slot(x)); bump(x, 'bookingRequests');
    if (x.r.chance(0.7)) await approveBooking(x.world.operator, b.id).then(() => bump(x, 'bookingsApproved'), (e) => { code(e); bump(x, 'conflictsBlocked'); });
    else await rejectBooking(x.world.operator, b.id, { reason: 'Simulated decision' });
  },
  async conflict(x) {
    const s = slot(x); const pair = [];
    for (const [i, c] of x.world.clubs.entries()) pair.push(await request(x, c, i ? 'Hack finals' : 'Unplugged finals', s));
    bump(x, 'bookingRequests', pair.length);
    const res = await Promise.allSettled(pair.map((b) => approveBooking(x.world.operator, b.id)));
    const won = res.filter((q) => q.status === 'fulfilled').length;
    res.forEach((q) => { if (q.status === 'rejected') code(q.reason); });
    if (won > 1) throw new Error('overlapping approvals both succeeded');
    bump(x, 'bookingsApproved', won); bump(x, 'conflictsBlocked', pair.length - won);
    say(x, `Two clubs, one slot, approvals fired together: ${won} approved, ${pair.length - won} blocked by PostgreSQL`, 'good');
  },
  async guest(x) {
    if ((x.stats.guests ?? 0) >= 60) return;
    const name = `${x.r.pick(FIRST)} ${x.r.pick(LAST)}`;
    const g = await createGuest(x.world.operator, { name, category: x.r.pick(['performer', 'speaker', 'vip'] as const), eventId: null, coordinatorName: 'Sim desk', coordinatorPhone: '', arrivalDetails: '', departureDetails: '', accommodation: '', transport: '', reportingPlace: 'Main Gate', specialRequirements: '', internalNotes: '' });
    const link = await invite(x.world.operator, g.id);
    const view = await respondByToken(link.path.split('/').pop()!, true, '');
    const s = await scan(x.world.guard, { credential: view.pass!.credential!, checkpointId: x.world.checkpoints.campus }, 'in');
    bump(x, 'guests'); if (s.ok) bump(x, 'entries');
    say(x, `${name} accepted, received a pass and checked in`, 'good');
  },
  async incident(x) {
    if ((x.stats.incidents ?? 0) >= 10) return;
    await db.q(`INSERT INTO incidents (festival_id, category, severity, location, description, reporter_id) VALUES ($1,'crowd',$2,'Mess 1 Food Court','Simulated: queue spilling into the walkway',$3)`, [x.world.festivalId, x.r.pick(['low', 'medium', 'high']), x.world.guard.userId]);
    bump(x, 'incidents'); emit(rooms.ops(x.world.festivalId), 'incidents');
  },
  async queue(x) {
    const s = x.r.pick(x.world.stalls);
    await db.q('UPDATE vendors SET queue_people=$2, queue_updated_at=now() WHERE id=$1', [s.actor.vendorIds[0], x.input.scenario === 'food_rush' ? x.r.int(10, 40) : x.r.int(0, 12)]);
    emit(rooms.everyone(x.world.festivalId), 'stalls');
  },
};
function choose(x: Run): Op {
  const mix = Object.entries(MIX[x.input.scenario]) as [Op, number][];
  let n = x.r.next() * mix.reduce((s, [, w]) => s + w, 0);
  for (const [op, w] of mix) if ((n -= w) < 0) return op;
  return mix[0][0];
}
const persist = (x: Run, status: string, error: string | null = null) => db.q(`UPDATE simulation_runs SET status=$2, tick=$3, stats=$4, log=$5, error=$6, ended_at = CASE WHEN $2 IN ('running','paused') THEN NULL ELSE now() END WHERE id=$1`, [x.id, status, x.tick, x.stats, JSON.stringify(x.log), error]);
const ping = (x: Run) => emit(rooms.user(x.owner.userId), 'simulation');

async function tick(x: Run) {
  // Ops run in sequence so a seed always makes the same choices. Concurrency happens inside individual ops.
  for (let i = 0; i < Math.min(SIM_LIMITS.maxOpsPerTick, x.input.intensity * 2) && x.state === 'running'; i++) {
    const op = choose(x);
    try { await OPS[op](x); bump(x, 'operations'); }
    catch (e) {
      if (e instanceof AppError) { bump(x, 'expectedRejections'); continue; }
      x.failures++; log.error({ err: e, op }, 'simulation step failed'); say(x, `Unexpected failure in "${op}"`, 'bad');
      if (x.failures >= 3) { x.state = 'ended'; run = null; await persist(x, 'failed', `Stopped after repeated failures in "${op}": ${(e as Error).message}`.slice(0, 300)); ping(x); return; }
    }
  }
  x.tick++;
  if (x.state !== 'running') return;
  if (x.tick >= SIM_LIMITS.maxTicks) { x.state = 'ended'; run = null; say(x, 'Scenario finished'); await persist(x, 'completed'); ping(x); return; }
  await persist(x, 'running'); ping(x);
  schedule(x);
}
function schedule(x: Run) { x.timer = setTimeout(() => { x.busy = tick(x).catch(async (e) => { log.error({ err: e }, 'simulation tick crashed'); x.state = 'ended'; if (run === x) run = null; await persist(x, 'failed', 'The simulation lost its database connection').catch(() => {}); }); }, Math.round(2000 / x.input.speed)); }

export async function start(a: Actor, input: Input) {
  if (run) throw conflict('SIMULATION_ACTIVE', 'A simulation is already running. Stop it first.');
  const claim = { state: 'running' } as Run; run = claim; // reserve the slot before any await
  try {
    const source = a.festivalKind === 'simulation' ? (await db.one('SELECT source_festival_id FROM simulation_runs WHERE festival_id=$1', [a.festivalId]))?.sourceFestivalId : a.festivalId;
    if (!source) throw conflict('NO_SOURCE', 'Switch back to the main festival first');
    const { id, world } = await withTx(async (tx) => {
      for (const s of await tx.q('SELECT festival_id AS id FROM simulation_runs WHERE festival_id IS NOT NULL')) await purgeFestival(tx, s.id);
      const name = SCENARIOS.find((s) => s.id === input.scenario)!.name;
      const w = await buildWorld(tx, `sim-${Date.now().toString(36)}`, `Simulation: ${name}`, { ownerId: a.userId, capacity: input.scenario === 'auditorium_capacity' ? { 'main-auditorium': 60 } : {} });
      const r = (await tx.one(`INSERT INTO simulation_runs (festival_id, source_festival_id, scenario, seed, speed, intensity, status, started_by) VALUES ($1,$2,$3,$4,$5,$6,'running',$7) RETURNING id`, [w.festivalId, source, input.scenario, input.seed, input.speed, input.intensity, a.userId]))!;
      await audit(tx, { ...a, festivalId: source }, 'simulation.start', 'simulation', r.id, input);
      return { id: r.id as string, world: w };
    });
    const x: Run = { id, input, owner: a, world, r: rng(input.seed), people: [], tick: 0, busy: Promise.resolve(), state: 'running', stats: {}, log: [], failures: 0, day: 0 };
    if (input.scenario === 'auditorium_capacity') say(x, 'Main Auditorium capacity is scaled down to 60 for this scenario');
    run = x; schedule(x);
    return { id, festivalId: world.festivalId };
  } catch (e) { if (run === claim) run = null; throw e; }
}
const current = (id: string) => { if (!run || run.id !== id) throw conflict('NOT_RUNNING', 'This simulation is no longer active'); return run; };
export async function pause(id: string) { const x = current(id); clearTimeout(x.timer); x.state = 'paused'; await x.busy; await persist(x, 'paused'); ping(x); return { id, status: 'paused' }; }
export async function resume(id: string) { const x = current(id); if (x.state !== 'paused') throw conflict('INVALID_STATE', 'The simulation is not paused'); x.state = 'running'; await persist(x, 'running'); schedule(x); ping(x); return { id, status: 'running' }; }
export async function stop(id: string) { const x = current(id); clearTimeout(x.timer); x.state = 'ended'; await x.busy; run = null; say(x, 'Stopped by operator'); await persist(x, 'stopped'); ping(x); return { id, status: 'stopped' }; }
/** Removes the generated festival. Only ids recorded in simulation_runs are ever purged. */
export async function reset(a: Actor, id: string) {
  const r = await db.one('SELECT festival_id, source_festival_id FROM simulation_runs WHERE id=$1 AND (started_by=$2 OR source_festival_id=$3)', [id, a.userId, a.festivalId]);
  if (!r) throw notFound('Simulation');
  if (run?.id === id) await stop(id);
  await withTx(async (tx) => { await purgeFestival(tx, r.festivalId); await audit(tx, { ...a, festivalId: r.sourceFestivalId }, 'simulation.reset', 'simulation', id); });
  emit(rooms.user(a.userId), 'simulation');
  return { id, status: 'reset' };
}
export const status = async (a: Actor, id?: string) => (await db.one(`SELECT s.*, f.name AS festival_name FROM simulation_runs s JOIN festivals f ON f.id=s.festival_id WHERE ($1::uuid IS NULL OR s.id=$1) AND (s.started_by=$2 OR s.source_festival_id=$3) ORDER BY s.created_at DESC LIMIT 1`, [id ?? null, a.userId, a.festivalId])) ?? null;
export async function stopEngine() { if (run?.id) await stop(run.id).catch(() => { run = null; }); }
/** A restart loses the in-memory world, so unfinished runs are labelled rather than left looking alive. */
export const markInterrupted = () => db.q(`UPDATE simulation_runs SET status='interrupted', ended_at=now(), error='The server restarted during this run' WHERE status IN ('running','paused')`);
