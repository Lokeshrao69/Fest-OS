import { z } from 'zod';
import { ANNOUNCEMENT_CATEGORIES, AUDIENCES, INCIDENT_CATEGORIES, INTERESTS, ROLES, SCENARIOS, SEVERITIES, VENUE_CATEGORIES, ZONES } from './constants.ts';

const text = (max: number, min = 0) => z.string().trim().min(min, min > 0 ? 'Required' : undefined).max(max);
const when = z.iso.datetime({ offset: true, message: 'Enter a valid date and time' });
export const uuid = z.uuid();
export const idemKey = z.string().regex(/^[A-Za-z0-9_-]{8,80}$/, 'Invalid idempotency key');
export const passwordSchema = z.string().min(10, 'Use at least 10 characters').max(128)
  .refine((p) => /[a-zA-Z]/.test(p) && /\d/.test(p), 'Include at least one letter and one number');

export const registerSchema = z.object({ fullName: text(80, 2), email: z.email('Enter a valid email').max(160), password: passwordSchema, interests: z.array(z.enum(INTERESTS)).max(10).default([]) });
export const loginSchema = z.object({ email: z.email('Enter a valid email').max(160), password: z.string().min(1, 'Enter your password').max(128) });
export const profileSchema = z.object({ fullName: text(80, 2), interests: z.array(z.enum(INTERESTS)).max(10), budgetPaise: z.int().min(0).max(100_000_00).nullable() });

export const venueSchema = z.object({
  name: text(80, 2), description: text(500), location: text(120), area: z.enum(['north', 'central', 'south']), category: z.enum(VENUE_CATEGORIES),
  capacity: z.int().min(1).max(50_000), hasProjector: z.boolean(), hasAudio: z.boolean(), hasMics: z.boolean(), hasStage: z.boolean(), accessible: z.boolean(),
  accessibilityNotes: text(300), isIndoor: z.boolean(), status: z.enum(['available', 'unavailable']), setupMinutes: z.int().min(0).max(240), cleanupMinutes: z.int().min(0).max(240),
});
export const maintenanceSchema = z.object({ startTime: when, endTime: when, reason: text(200, 3) }).refine((v) => v.endTime > v.startTime || Date.parse(v.endTime) > Date.parse(v.startTime), { path: ['endTime'], message: 'End must be after start' });

const needs = { needsProjector: z.boolean().default(false), needsAudio: z.boolean().default(false), needsMics: z.boolean().default(false), needsStage: z.boolean().default(false), needsAccessible: z.boolean().default(false) };
const slot = { startTime: when, endTime: when };
const validSlot = (v: { startTime: string; endTime: string }) => { const d = Date.parse(v.endTime) - Date.parse(v.startTime); return d > 0 && d <= 86_400_000; };
const slotError = { path: ['endTime'], message: 'End must be after start, within 24 hours' };
export const bookingSchema = z.object({
  venueId: uuid, title: text(120, 3), purpose: text(500, 3), category: z.enum(INTERESTS), ...slot, headcount: z.int().min(1).max(50_000), ...needs,
  equipmentNotes: text(500).default(''), notes: text(500).default(''), setupMinutes: z.int().min(0).max(240).default(0), cleanupMinutes: z.int().min(0).max(240).default(0),
  asDraft: z.boolean().default(false),
}).refine(validSlot, slotError);
export const recommendSchema = z.object({ preferredVenueId: uuid.nullish(), category: z.enum(INTERESTS), ...slot, headcount: z.int().min(1).max(50_000), ...needs, excludeBookingId: uuid.nullish() }).refine(validSlot, slotError);
export const rejectSchema = z.object({ reason: text(500, 3), suggestedVenueId: uuid.nullish(), suggestedStart: when.nullish(), suggestedEnd: when.nullish() });

export const eventSchema = z.object({
  title: text(120, 3), description: text(1500), category: z.enum(INTERESTS), performer: text(120).nullish(), venueId: uuid, bookingId: uuid.nullish(), ...slot,
  requiresRegistration: z.boolean().default(false), capacity: z.int().min(1).max(50_000).nullish(),
}).refine(validSlot, slotError);

export const topupSchema = z.object({ amountPaise: z.int().min(1000, 'Minimum ₹10').max(1_000_000, 'Maximum ₹10,000') });
export const orderSchema = z.object({ items: z.array(z.object({ itemId: uuid, quantity: z.int().min(1).max(50) })).min(1).max(30) });
/** `totalPaise` is what the attendee saw. The server prices the order itself and refuses if the two differ. */
export const payStallSchema = orderSchema.extend({ vendorId: uuid, totalPaise: z.int().positive() });
export const redeemSchema = z.object({ token: z.string().min(8).max(200), orderId: uuid, amountPaise: z.int().positive() });
export const refundSchema = z.object({ paymentId: uuid, amountPaise: z.int().positive(), reason: text(300, 3) });
export const itemSchema = z.object({ name: text(60, 2), category: text(40, 2), pricePaise: z.int().min(100).max(1_000_000), isVeg: z.boolean(), available: z.boolean() });
export const stallSchema = z.object({ name: text(80, 2), description: text(300), cuisine: text(60), status: z.enum(['open', 'closed']) });

export const guestSchema = z.object({
  name: text(100, 2), category: z.enum(['vip', 'performer', 'speaker']), eventId: uuid.nullish(), coordinatorName: text(80), coordinatorPhone: text(30),
  arrivalAt: when.nullish(), arrivalDetails: text(200), departureAt: when.nullish(), departureDetails: text(200), accommodation: text(300), transport: text(300),
  reportingAt: when.nullish(), reportingPlace: text(120), specialRequirements: text(500), internalNotes: text(1000),
}).refine((g) => !g.arrivalAt || !g.departureAt || Date.parse(g.departureAt) > Date.parse(g.arrivalAt), { path: ['departureAt'], message: 'Departure must be after arrival' });

/** Everyone needs the Main Gate to reach anything else. To keep someone out entirely, revoke the pass. */
export const accessSchema = z.object({ zones: z.array(z.enum(ZONES)).max(ZONES.length).refine((v) => v.includes('campus'), 'Every pass opens the Main Gate').transform((v) => ZONES.filter((x) => v.includes(x))) });
export const scanSchema = z.object({ credential: z.string().min(4).max(300), checkpointId: uuid });
export const announcementSchema = z.object({ title: text(120, 3), body: text(1000, 3), category: z.enum(ANNOUNCEMENT_CATEGORIES), audience: z.enum(AUDIENCES), eventId: uuid.nullish(), venueId: uuid.nullish() })
  .refine((a) => a.audience !== 'event' || a.eventId, { path: ['eventId'], message: 'Choose an event' }).refine((a) => a.audience !== 'venue' || a.venueId, { path: ['venueId'], message: 'Choose a venue' });
export const incidentSchema = z.object({ category: z.enum(INCIDENT_CATEGORIES), severity: z.enum(SEVERITIES), venueId: uuid.nullish(), location: text(120), description: text(1000, 5) });
export const incidentUpdateSchema = z.object({ status: z.enum(['open', 'in_progress', 'resolved']).optional(), assignedTo: uuid.nullish(), resolution: text(1000).optional() });
export const festivalSchema = z.object({ name: text(120, 2), tagline: text(160), startsOn: z.iso.date(), endsOn: z.iso.date(), registrationOpen: z.boolean(), amberPct: z.int().min(1).max(99), redPct: z.int().min(2).max(100), tokenTtlSeconds: z.int().min(5).max(600) })
  .refine((f) => f.endsOn >= f.startsOn, { path: ['endsOn'], message: 'End date is before the start date' }).refine((f) => f.redPct > f.amberPct, { path: ['redPct'], message: 'Must be higher than the amber threshold' });
/** Minutes the concerts are running late. */
export const bstSchema = z.object({ minutes: z.int().min(0).max(600) });
export const clubSchema = z.object({ name: text(80, 2), category: text(40) });
export const userCreateSchema = z.object({ fullName: text(80, 2), email: z.email().max(160), password: passwordSchema, role: z.enum(ROLES), clubId: uuid.nullish(), vendorId: uuid.nullish() });
export const simulationSchema = z.object({ scenario: z.enum(SCENARIOS.map((s) => s.id) as [string, ...string[]]), seed: z.int().min(1).max(2_147_483_647), speed: z.int().min(1).max(10), intensity: z.int().min(1).max(5) });
