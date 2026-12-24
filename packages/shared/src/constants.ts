export const ROLES = ['attendee', 'club', 'vendor', 'admin', 'security', 'guest'] as const;
export type Role = (typeof ROLES)[number];
export const INTERESTS = ['Music', 'Dance', 'Technology', 'Gaming', 'Entrepreneurship', 'Workshops', 'Sports', 'Art', 'Food', 'Comedy'] as const;
export type Interest = (typeof INTERESTS)[number];
export const BOOKING_STATUSES = ['draft', 'pending', 'approved', 'rejected', 'cancelled', 'completed'] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];
export const VENUE_CATEGORIES = ['auditorium', 'lecture', 'seminar', 'lab', 'arena', 'open_air', 'sports', 'food', 'exhibition', 'gate'] as const;
export type VenueCategory = (typeof VENUE_CATEGORIES)[number];
export const ZONES = ['general', 'vip', 'backstage', 'workshop'] as const;
export type Zone = (typeof ZONES)[number];
export const PASS_TYPES = ['attendee', 'vip', 'performer', 'speaker', 'vendor', 'volunteer', 'organiser'] as const;
export type PassType = (typeof PASS_TYPES)[number];
/** Access zones granted by each pass type. */
export const PASS_ZONES: Record<PassType, Zone[]> = {
  attendee: ['general', 'workshop'],
  vip: ['general', 'vip', 'workshop'],
  performer: ['general', 'vip', 'backstage'],
  speaker: ['general', 'vip', 'workshop'],
  vendor: ['general'],
  volunteer: ['general', 'workshop', 'backstage'],
  organiser: ['general', 'vip', 'workshop', 'backstage'],
};
export const ANNOUNCEMENT_CATEGORIES = ['schedule', 'venue', 'general', 'capacity', 'operational', 'urgent'] as const;
export const AUDIENCES = ['everyone', 'attendee', 'vendor', 'club', 'guest', 'security', 'event', 'venue'] as const;
export const INCIDENT_CATEGORIES = ['medical', 'security', 'crowd', 'technical', 'facility', 'lost_found', 'other'] as const;
export const SEVERITIES = ['low', 'medium', 'high', 'critical'] as const;
export const SCAN_RESULTS = {
  approved: 'Valid - entry approved',
  exit_recorded: 'Exit recorded',
  invalid: 'Invalid pass',
  expired: 'Expired pass',
  not_yet_valid: 'Pass not valid yet',
  revoked: 'Revoked pass',
  already_inside: 'Already checked in',
  not_inside: 'Not checked in here',
  wrong_zone: 'Wrong access zone',
  at_capacity: 'Venue at capacity',
  paused: 'Admissions paused',
} as const;
export type ScanResult = keyof typeof SCAN_RESULTS;
export const SCENARIOS = [
  { id: 'normal', name: 'Normal operations', summary: 'Arrivals, stall sales, venue movement and booking requests at a steady pace.' },
  { id: 'food_rush', name: 'Food court rush', summary: 'Lunch-hour demand: most activity shifts to orders and redemptions, queues grow.' },
  { id: 'auditorium_capacity', name: 'Auditorium near capacity', summary: 'Entry scans fill the Main Auditorium until warnings fire and admissions are refused.' },
  { id: 'booking_conflict', name: 'Conflicting requests', summary: 'Clubs compete for the same auditorium slots; approvals are fired in parallel.' },
  { id: 'duplicate_qr', name: 'Duplicate QR redemption', summary: 'Every token is redeemed several times at once. Exactly one charge may survive.' },
  { id: 'network_recovery', name: 'Network interruption', summary: 'Payment responses are discarded after commit, then recovered with the same key.' },
  { id: 'performer_arrival', name: 'Performer arrival', summary: 'Guests are invited, accept, receive passes and check in at the gate.' },
] as const;
export type ScenarioId = (typeof SCENARIOS)[number]['id'];
export const SIM_LIMITS = { maxTicks: 240, maxOpsPerTick: 12, maxAttendees: 300 } as const;
