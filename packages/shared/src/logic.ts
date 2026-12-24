import type { Interest, VenueCategory } from './constants.ts';

/** Half-open [start, end): back-to-back slots do not overlap. */
export function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

export type Level = 'normal' | 'amber' | 'red';
export function occupancyLevel(occupancy: number, capacity: number, amberPct: number, redPct: number): Level {
  const pct = (occupancy / capacity) * 100;
  return pct >= redPct ? 'red' : pct >= amberPct ? 'amber' : 'normal';
}
export const LEVEL_LABEL: Record<Level, string> = { normal: 'Comfortable', amber: 'Filling up', red: 'Nearly full' };

// ───────── Queue estimation ─────────
export interface QueueSignals { reportedPeople: number | null; reportedAt: number | null; completionsLast15Min: number; now: number }
export type QueueEstimate =
  | { status: 'estimate'; minutes: number; basis: string }
  | { status: 'insufficient'; reason: string };
export const QUEUE_REPORT_MAX_AGE_MIN = 20;
/**
 * Transaction volume alone cannot reveal queue length, so an estimate needs BOTH a fresh stall-reported
 * headcount and an observed service rate. Anything less is reported as insufficient data.
 */
export function estimateQueue(s: QueueSignals): QueueEstimate {
  if (s.reportedPeople === null || s.reportedAt === null) return { status: 'insufficient', reason: 'The stall has not reported its queue' };
  const age = Math.floor((s.now - s.reportedAt) / 60_000);
  if (age > QUEUE_REPORT_MAX_AGE_MIN) return { status: 'insufficient', reason: `Last stall report is ${age} min old` };
  if (s.reportedPeople === 0) return { status: 'estimate', minutes: 0, basis: 'Stall reports no queue' };
  if (s.completionsLast15Min < 3) return { status: 'insufficient', reason: 'Too few recent orders to judge speed' };
  const perMinute = s.completionsLast15Min / 15;
  return { status: 'estimate', minutes: Math.min(90, Math.max(1, Math.round(s.reportedPeople / perMinute))), basis: `${s.reportedPeople} waiting, ${s.completionsLast15Min} orders in 15 min` };
}

// ───────── Venue recommendation ─────────
export interface VenueCandidate {
  id: string; name: string; category: VenueCategory; area: string; capacity: number;
  hasProjector: boolean; hasAudio: boolean; hasMics: boolean; hasStage: boolean; accessible: boolean;
  setupMinutes: number; cleanupMinutes: number;
  /** Reserved periods (approved bookings and maintenance), epoch ms. */
  busy: { from: number; until: number }[];
}
export interface VenueNeed {
  start: number; end: number; headcount: number; category: Interest;
  needsProjector: boolean; needsAudio: boolean; needsMics: boolean; needsStage: boolean; needsAccessible: boolean;
  preferred?: { id: string; area: string } | null; now?: number;
}
export interface VenueSuggestion { venueId: string; venueName: string; capacity: number; start: number; end: number; score: number; shiftMinutes: number; explanation: string }
/** Time shifts tried, in order of preference. */
export const SHIFTS_MIN = [0, 30, -30, 60, -60, 90, -90, 120, -120, 180, -180];
const FITS: Record<Interest, VenueCategory[]> = {
  Music: ['open_air', 'auditorium'], Dance: ['auditorium', 'open_air'], Technology: ['lecture', 'seminar', 'lab'], Gaming: ['arena', 'lab'], Entrepreneurship: ['seminar', 'lecture', 'auditorium'],
  Workshops: ['lab', 'seminar', 'lecture'], Sports: ['sports', 'arena'], Art: ['exhibition', 'auditorium'], Food: ['food', 'exhibition'], Comedy: ['auditorium', 'open_air', 'lecture'],
};
const NEEDS = [['needsProjector', 'hasProjector', 'projector'], ['needsAudio', 'hasAudio', 'audio system'], ['needsMics', 'hasMics', 'microphones'], ['needsStage', 'hasStage', 'stage'], ['needsAccessible', 'accessible', 'step-free access']] as const;

export function missingFacilities(v: Pick<VenueCandidate, 'hasProjector' | 'hasAudio' | 'hasMics' | 'hasStage' | 'accessible'>, n: Pick<VenueNeed, (typeof NEEDS)[number][0]>): string[] {
  return NEEDS.filter(([need, has]) => n[need] && !v[has]).map(([, , label]) => label);
}
/**
 * Step 1 drops venues that are too small, lack equipment or have no free slot. Step 2 scores the rest out of 100:
 * time closeness 40, capacity fit 25, category fit 20, location 15. Ties break by name so output is deterministic.
 */
export function recommendVenues(venues: VenueCandidate[], need: VenueNeed, limit = 3): VenueSuggestion[] {
  const duration = need.end - need.start;
  const wanted = NEEDS.filter(([k]) => need[k]).map(([, , label]) => label);
  const out: VenueSuggestion[] = [];
  for (const v of venues) {
    if (v.capacity < need.headcount || missingFacilities(v, need).length) continue;
    const shift = SHIFTS_MIN.find((m) => {
      const from = need.start + m * 60_000;
      if (need.now !== undefined && from < need.now) return false;
      const bFrom = from - v.setupMinutes * 60_000; const bUntil = from + duration + v.cleanupMinutes * 60_000;
      return !v.busy.some((b) => overlaps(bFrom, bUntil, b.from, b.until));
    });
    if (shift === undefined) continue;
    const time = 40 * (1 - Math.abs(shift) / 180);
    const fill = need.headcount / v.capacity;
    const capacity = 25 * Math.min(1, fill / 0.6);
    const rank = FITS[need.category].indexOf(v.category);
    const category = rank === 0 ? 20 : rank > 0 ? 14 : 4;
    const location = !need.preferred ? 8 : v.id === need.preferred.id ? 15 : v.area === need.preferred.area ? 11 : 4;
    const whenText = shift === 0 ? 'is available at your requested time' : `is free ${Math.abs(shift)} minutes ${shift > 0 ? 'later' : 'earlier'}`;
    const equip = wanted.length ? `, supports your required ${wanted.length > 1 ? `${wanted.slice(0, -1).join(', ')} and ${wanted.at(-1)}` : wanted[0]}` : '';
    out.push({
      venueId: v.id, venueName: v.name, capacity: v.capacity, start: need.start + shift * 60_000, end: need.end + shift * 60_000, shiftMinutes: shift,
      score: Math.round(time + capacity + category + location), explanation: `${v.name} ${whenText}${equip} and has capacity for ${v.capacity.toLocaleString('en-IN')} people.`,
    });
  }
  return out.sort((a, b) => b.score - a.score || a.venueName.localeCompare(b.venueName)).slice(0, limit);
}

// ───────── Itinerary ─────────
export interface PlanEvent {
  id: string; title: string; category: Interest; start: number; end: number; venueNode: string | null; featured: boolean;
  requiresRegistration: boolean; seatsLeft: number | null; popularity: number; venueLoadPct: number;
}
export interface PlanPick { eventId: string; score: number; reasons: string[] }
export function findConflicts(events: { id: string; start: number; end: number }[]): [string, string][] {
  const sorted = [...events].sort((a, b) => a.start - b.start);
  const out: [string, string][] = [];
  for (let i = 0; i < sorted.length; i++)
    for (let j = i + 1; j < sorted.length && sorted[j].start < sorted[i].end; j++) out.push([sorted[i].id, sorted[j].id]);
  return out;
}
/**
 * Greedy by score, never overlapping anything already chosen, leaving walking time between venues.
 * Popularity counts only when at least 5 people have registered or favourited the event.
 */
export function suggestItinerary(events: PlanEvent[], opts: { interests: string[]; committed: PlanEvent[]; now: number; walk?: (a: string | null, b: string | null) => number; maxPerDay?: number; dayOf?: (ms: number) => string }): PlanPick[] {
  const walk = opts.walk ?? (() => 0);
  const dayOf = opts.dayOf ?? ((ms) => new Date(ms).toISOString().slice(0, 10));
  const maxPop = Math.max(1, ...events.map((e) => e.popularity));
  const scored = events
    .filter((e) => e.start > opts.now && !opts.committed.some((c) => c.id === e.id) && (!e.requiresRegistration || e.seatsLeft === null || e.seatsLeft > 0))
    .map((e) => {
      let score = 0; const reasons: string[] = [];
      if (opts.interests.includes(e.category)) { score += 50; reasons.push(`Matches your interest in ${e.category}`); }
      if (e.popularity >= 5) { score += 20 * (e.popularity / maxPop); if (e.popularity / maxPop > 0.6) reasons.push('Popular with other attendees'); }
      if (e.featured) { score += 12; reasons.push('Festival highlight'); }
      if (e.venueLoadPct < 50) score += 8;
      if (e.requiresRegistration && e.seatsLeft !== null) reasons.push(`${e.seatsLeft} seats left`);
      return { e, score, reasons };
    })
    .filter((s) => s.score >= 20)
    .sort((a, b) => b.score - a.score || a.e.start - b.e.start || a.e.id.localeCompare(b.e.id));
  const chosen: PlanEvent[] = [...opts.committed];
  const perDay = new Map<string, number>();
  const picks: (PlanPick & { start: number })[] = [];
  for (const s of scored) {
    const day = dayOf(s.e.start);
    if ((perDay.get(day) ?? 0) >= (opts.maxPerDay ?? 4)) continue;
    const clash = chosen.some((c) => { const gap = walk(c.venueNode, s.e.venueNode) * 60_000; return overlaps(s.e.start, s.e.end + gap, c.start, c.end + gap); });
    if (clash) continue;
    chosen.push(s.e); perDay.set(day, (perDay.get(day) ?? 0) + 1);
    picks.push({ eventId: s.e.id, score: Math.round(s.score), reasons: [...s.reasons, 'Fits your schedule'], start: s.e.start });
  }
  return picks.sort((a, b) => a.start - b.start).map(({ start: _start, ...p }) => p);
}
