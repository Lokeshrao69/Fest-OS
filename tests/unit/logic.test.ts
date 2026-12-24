import { describe, expect, it } from 'vitest';
import { FOOTPRINTS, bookingSchema, cartTotal, estimateQueue, findConflicts, formatPaise, occupancyLevel, overlaps, PASS_ZONES, passwordSchema, recommendVenues, registerSchema, route, rupeesToPaise, suggestItinerary, type PlanEvent, type VenueCandidate, type VenueNeed } from '@festos/shared';

const H = 3_600_000; const T0 = Date.UTC(2027, 0, 10, 10);
describe('money', () => {
  it('parses rupees exactly, without floating point drift', () => { expect(rupeesToPaise('0.29')).toBe(29); expect(rupeesToPaise('1.1')).toBe(110); expect(rupeesToPaise('19.99')).toBe(1999); expect(rupeesToPaise(250)).toBe(25_000); });
  it.each(['', '-5', '1.234', '1e5', 'abc', '99999999'])('rejects %j', (v) => { expect(() => rupeesToPaise(v)).toThrow(); });
  it('formats and totals', () => { expect(formatPaise(12_345_678)).toBe('₹1,23,456.78'); expect(formatPaise(-500)).toBe('-₹5'); expect(cartTotal([{ pricePaise: 1999, quantity: 3 }, { pricePaise: 1, quantity: 1 }])).toBe(5998); expect(() => cartTotal([{ pricePaise: 10.5, quantity: 1 }])).toThrow(); });
});
describe('overlap', () => { it('treats intervals as half-open', () => { expect(overlaps(0, 10, 10, 20)).toBe(false); expect(overlaps(0, 10, 9, 20)).toBe(true); expect(overlaps(0, 30, 10, 20)).toBe(true); }); });
describe('occupancy level', () => { it('switches at the configured thresholds', () => { expect(occupancyLevel(74, 100, 75, 90)).toBe('normal'); expect(occupancyLevel(75, 100, 75, 90)).toBe('amber'); expect(occupancyLevel(90, 100, 75, 90)).toBe('red'); }); });
describe('queue estimate', () => {
  const base = { reportedPeople: 10, reportedAt: T0 - 60_000, completionsLast15Min: 15, now: T0 };
  it('combines headcount with observed speed', () => expect(estimateQueue(base)).toMatchObject({ status: 'estimate', minutes: 10 }));
  it('declines to guess without a fresh report or enough orders', () => { for (const s of [{ ...base, reportedPeople: null }, { ...base, reportedAt: T0 - 21 * 60_000 }, { ...base, completionsLast15Min: 2 }]) expect(estimateQueue(s).status).toBe('insufficient'); });
  it('accepts a reported empty queue', () => expect(estimateQueue({ ...base, reportedPeople: 0, completionsLast15Min: 0 })).toMatchObject({ minutes: 0 }));
});
describe('venue recommendation', () => {
  const v = (id: string, o: Partial<VenueCandidate> = {}): VenueCandidate => ({ id, name: id, category: 'seminar', area: 'north', capacity: 200, hasProjector: true, hasAudio: true, hasMics: true, hasStage: true, accessible: true, setupMinutes: 0, cleanupMinutes: 0, busy: [], ...o });
  const need: VenueNeed = { start: T0, end: T0 + 2 * H, headcount: 120, category: 'Technology', needsProjector: true, needsAudio: false, needsMics: false, needsStage: false, needsAccessible: false, preferred: { id: 'x', area: 'north' } };
  it('filters out unsuitable venues', () => expect(recommendVenues([v('small', { capacity: 100 }), v('dark', { hasProjector: false }), v('ok')], need).map((r) => r.venueId)).toEqual(['ok']));
  it('prefers the requested time over a shift', () => { const r = recommendVenues([v('busy', { busy: [{ from: T0, until: T0 + 2 * H }] }), v('free')], need); expect(r[0]).toMatchObject({ venueId: 'free', shiftMinutes: 0 }); expect(r[1].shiftMinutes).toBe(120); });
  it('never proposes an occupied slot, including setup and cleanup', () => { const busy = [{ from: T0 - 1 * H, until: T0 }]; const [r] = recommendVenues([v('a', { setupMinutes: 30, busy })], need); expect(r.shiftMinutes).toBe(30); });
  it('drops venues with no slot at all', () => expect(recommendVenues([v('a', { busy: [{ from: T0 - 24 * H, until: T0 + 24 * H }] })], need)).toEqual([]));
  it('explains itself and is deterministic', () => { const vs = [v('B'), v('A')]; const r = recommendVenues(vs, need); expect(r.map((x) => x.venueName)).toEqual(['A', 'B']); expect(recommendVenues([...vs].reverse(), need)).toEqual(r); expect(r[0].explanation).toBe('A is available at your requested time, supports your required projector and has capacity for 200 people.'); });
  it('does not suggest the past', () => { const r = recommendVenues([v('a', { busy: [{ from: T0, until: T0 + 1 * H }] })], { ...need, now: T0 - 10 * 60_000 }); expect(r[0].start).toBeGreaterThanOrEqual(T0); });
});
describe('itinerary', () => {
  const e = (id: string, start: number, o: Partial<PlanEvent> = {}): PlanEvent => ({ id, title: id, category: 'Music', start: T0 + start * H, end: T0 + (start + 1) * H, venueNode: 'food-court', featured: false, requiresRegistration: false, seatsLeft: null, popularity: 0, venueLoadPct: 0, ...o });
  it('finds conflicts but not back-to-back events', () => expect(findConflicts([e('a', 0), e('b', 1), e('c', 1.5)])).toEqual([['b', 'c']]));
  it('returns a conflict-free plan of interesting events', () => { const evs = [e('a', 1), e('b', 1.5, { featured: true }), e('c', 3), e('d', 5, { category: 'Art' }), e('full', 7, { requiresRegistration: true, seatsLeft: 0 })]; const p = suggestItinerary(evs, { interests: ['Music'], committed: [], now: T0 }); expect(p.map((x) => x.eventId)).toEqual(['b', 'c']); expect(p[0].reasons).toContain('Matches your interest in Music'); });
  it('leaves walking time and respects existing plans', () => { const p = suggestItinerary([e('a', 1), e('b', 2)], { interests: ['Music'], committed: [e('mine', 0)], now: T0 - H, walk: () => 10 }); expect(p.map((x) => x.eventId)).toEqual(['b']); });
});
describe('campus routing', () => {
  it('connects every building and stall to the gate, step-free except the upstairs seminar hall', () => {
    expect(route('gate-north', 'seminar-hall-a')).not.toBeNull(); expect(route('gate-north', 'seminar-hall-a', true)).toBeNull();
    for (const n of [...Object.keys(FOOTPRINTS).filter((x) => x !== 'seminar-hall-a'), 'stall-1', 'stall-2', 'stall-3', 'stall-4', 'stall-5', 'stall-6']) expect(route('gate-north', n, true), n).not.toBeNull();
  });
  it('finds routes and avoids steps on request', () => { expect(route('food-court', 'main-auditorium')!.minutes).toBeGreaterThan(0); const direct = route('main-auditorium', 'seminar-hall-b')!; const ramp = route('main-auditorium', 'seminar-hall-b', true)!; expect(ramp.metres).toBeGreaterThan(direct.metres); expect(route('food-court', 'nowhere')).toBeNull(); });
});
describe('input validation and policy', () => {
  it('has no role field at registration', () => expect(registerSchema.parse({ fullName: 'Ab', email: 'a@b.co', password: 'longenough1', role: 'admin' })).not.toHaveProperty('role'));
  it('checks passwords and intervals', () => { expect(passwordSchema.safeParse('short1').success).toBe(false); expect(passwordSchema.safeParse('onlyletters').success).toBe(false); const b = { venueId: crypto.randomUUID(), title: 'abc', purpose: 'abc', category: 'Music', headcount: 1, startTime: new Date(T0).toISOString(), endTime: new Date(T0).toISOString() }; expect(bookingSchema.safeParse(b).success).toBe(false); expect(bookingSchema.safeParse({ ...b, endTime: new Date(T0 + 25 * H).toISOString() }).success).toBe(false); expect(bookingSchema.safeParse({ ...b, endTime: new Date(T0 + H).toISOString() }).success).toBe(true); });
  it('keeps backstage away from attendees', () => { expect(PASS_ZONES.attendee).not.toContain('backstage'); expect(PASS_ZONES.performer).toContain('backstage'); });
});
