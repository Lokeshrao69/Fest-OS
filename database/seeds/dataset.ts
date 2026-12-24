import { PASS_ZONES, ZONE_LABEL, type Interest, type Role } from '@festos/shared';
import type { Db } from '../../apps/api/src/database/pool.ts';
import { createUser } from '../../apps/api/src/modules/users/service.ts';
import { randomToken, sha256, shortCode } from '../../apps/api/src/security/tokens.ts';
import { FIRST, LAST, rng } from './names.ts';

export const VENUES = [
  ['main-auditorium', 'Main Auditorium', 'Flagship hall with raked seating, full lighting rig and green rooms.', 'Beside the academic block', 'north', 'auditorium', 'auditorium', 1000, 'pamsx', true, 30, 30],
  ['library-lawns', 'Library Lawns', 'The main festival stage, on the grass between the library and A-Block.', 'Between the library and A-Block', 'north', 'open_air', 'lawns', 1200, 'amsx', false, 45, 30],
  ['open-air-theatre', 'Amphitheatre', 'Small open-air amphitheatre for intimate shows.', 'South of the auditorium', 'north', 'open_air', null, 200, 'amsx', false, 45, 30],
  ['exhibition-hall', 'Exhibition Hall', 'Daylit gallery space with movable walls.', 'Academic block, auditorium side', 'north', 'exhibition', null, 250, 'pax', true, 30, 30],
  ['lecture-hall-101', 'F102', 'Tiered lecture hall with dual projection.', 'Academic block, F wing', 'north', 'lecture', null, 300, 'pamx', true, 10, 10],
  ['seminar-hall-a', 'Seminar Hall', 'Flat-floor hall with a small platform.', 'Upstairs in the auditorium building', 'north', 'seminar', null, 200, 'pams', true, 15, 15],
  ['seminar-hall-b', 'G101', 'Tutorial room, reached by a short flight of steps.', 'Academic block, G wing', 'north', 'seminar', null, 60, 'pam', true, 15, 15],
  ['workshop-lab', 'Central Workshop', 'Benches, power at every seat and a projector.', 'West side, south of the auditorium', 'central', 'lab', null, 60, 'pax', true, 15, 15],
  ['gaming-arena', 'Gaming Arena', 'LAN stations, spectator stand and caster desk.', 'Academic block, F wing', 'north', 'arena', null, 120, 'pamx', true, 30, 15],
  ['sports-ground', 'Sports Ground', 'Floodlit field with boundary seating.', 'Beside the Student Activity Centre', 'south', 'sports', null, 1500, 'amx', false, 30, 30],
  ['food-court', 'Mess 1 Food Court', 'Shaded seating between the stalls, with a busker corner.', 'Outside Mess 1', 'south', 'food', null, 300, 'ax', false, 15, 15],
  ['backstage', 'Artist Backstage', 'Green rooms and artist holding area. Backstage passes only.', 'Behind Main Auditorium', 'north', 'auditorium', 'backstage', 60, 'ax', true, 0, 0],
  ['pit', 'Pit', 'Standing area right in front of the main stage. Pit access only.', 'Library Lawns, front of stage', 'north', 'open_air', 'pit', 100, 'x', false, 0, 0],
  ['campus', 'Campus', 'Whole-campus admission through the Main Gate.', 'Main Gate, near the Hindu Temple', 'north', 'gate', 'campus', 6000, 'x', false, 0, 0],
] as const;
export const bookable = (slug: string) => !['campus', 'backstage', 'pit'].includes(slug);
/** Backstage and the pit are parts of a drawn venue, so they have no shape of their own. */
export const mapNode = (slug: string) => slug === 'campus' ? 'main-gate' : bookable(slug) ? slug : null;
/** Ordinary classrooms: bookable, but left off the map and never scanned. G101 and F102 are above because the map shows them. */
const run = (wing: string, from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `${wing}${from + i}`);
export const ROOMS = [
  ...run('F', 103, 105).map((name) => ({ name, category: 'lecture' as const, capacity: 300 })),
  ...[...run('G', 102, 107), ...run('G', 201, 207), ...run('F', 201, 207)].map((name) => ({ name, category: 'seminar' as const, capacity: 60 })),
].map((r) => ({ ...r, slug: r.name.toLowerCase(), description: r.category === 'lecture' ? 'Lecture hall.' : 'Tutorial room.', location: `Academic block, ${r.name[0]} wing, ${r.name[1] === '1' ? 'ground' : 'upper'} floor` }));
export async function addRooms(d: Db, festivalId: string) {
  for (const r of ROOMS) {
    await d.q(`INSERT INTO venues (festival_id, slug, name, description, location, area, category, capacity, has_projector, has_audio, has_mics, accessible, accessibility_notes, setup_minutes, cleanup_minutes)
      VALUES ($1,$2,$3,$4,$5,'north',$6,$7,true,$8,$8,false,'Step-free access has not been confirmed',10,10)`, [festivalId, r.slug, r.name, r.description, r.location, r.category, r.capacity, r.category === 'lecture']);
  }
}
export const accessNote = (slug: string, facilities: string) => slug === 'seminar-hall-a' ? 'Upstairs. Lift access has not been confirmed, so ask the organisers first' : facilities.includes('x') ? 'Step-free entrance and accessible toilet nearby' : 'Four steps at the entrance, no ramp';
const CLUBS = [['resonance', 'Resonance Music Club', 'Music'], ['binary', 'Binary Society', 'Technology'], ['natya', 'Natya Dance Collective', 'Dance'], ['pixel', 'Pixel Gaming Guild', 'Gaming'], ['canvas', 'Canvas Arts Circle', 'Art'], ['launchpad', 'Launchpad E-Cell', 'Entrepreneurship']] as const;
/** name, price in rupees, category, veg */
export const VENDORS = [
  ['dosa-junction', 'Dosa Junction', 'South Indian', 'S1', 'stall-1', [['Masala Dosa', 90, 'Mains', 1], ['Ghee Podi Dosa', 110, 'Mains', 1], ['Idli Vada Combo', 70, 'Mains', 1], ['Filter Coffee', 30, 'Drinks', 1], ['Mini Tiffin Platter', 150, 'Mains', 1]]],
  ['roll-republic', 'Roll Republic', 'Kathi rolls', 'S2', 'stall-2', [['Paneer Kathi Roll', 120, 'Rolls', 1], ['Chicken Tikka Roll', 140, 'Rolls', 0], ['Egg Roll', 80, 'Rolls', 0], ['Masala Fries', 70, 'Sides', 1], ['Mint Lemonade', 50, 'Drinks', 1]]],
  ['chaat-circuit', 'Chaat Circuit', 'Street food', 'S3', 'stall-3', [['Pani Puri', 40, 'Chaat', 1], ['Dahi Papdi Chaat', 60, 'Chaat', 1], ['Pav Bhaji', 100, 'Mains', 1], ['Sweet Lassi', 50, 'Drinks', 1]]],
  ['wok-this-way', 'Wok This Way', 'Indo-Chinese', 'S4', 'stall-4', [['Hakka Noodles', 110, 'Mains', 1], ['Chilli Chicken', 160, 'Mains', 0], ['Veg Momos', 80, 'Snacks', 1], ['Iced Tea', 45, 'Drinks', 1]]],
  ['frost-bite', 'Frostbite Creamery', 'Desserts', 'S5', 'stall-5', [['Mango Kulfi', 60, 'Desserts', 1], ['Brownie Sundae', 130, 'Desserts', 1], ['Cold Coffee', 80, 'Drinks', 1]]],
  ['merch-stand', 'AURA Merch Stand', 'Merchandise', 'S6', 'stall-6', [['AURA T-shirt', 399, 'Apparel', 1], ['Enamel Pin', 99, 'Accessories', 1], ['Sticker Pack', 49, 'Accessories', 1]]],
  // Wallets are redeemed at events the same way as at stalls: this counter sells paid entry and workshop kits.
  ['event-counter', 'AURA Event Counter', 'Event entry and kits', 'E1', null, [['Rocket Cup Team Entry', 150, 'Event entry', 1], ['Screen Print Kit', 200, 'Workshop kits', 1], ['Cook-off Ingredients', 120, 'Workshop kits', 1]]],
] as const;
/** day, start, end, venue, club, category, title, performer, featured, registration capacity, blurb */
type Ev = [number, string, string, string, string, Interest, string, string | null, boolean, number | null, string];
const EVENTS: Ev[] = [
  [0, '10:00', '11:30', 'main-auditorium', 'natya', 'Dance', 'Opening Ceremony: First Light', 'Natya Dance Collective', true, null, 'Lamp lighting, the campus anthem and a forty-dancer opening piece.'],
  [0, '12:00', '13:30', 'lecture-hall-101', 'launchpad', 'Entrepreneurship', 'Founders Unfiltered', 'Panel of five alumni founders', false, 200, 'Five founders on the year their company nearly closed.'],
  [0, '14:00', '17:00', 'workshop-lab', 'binary', 'Workshops', 'Build a Weather Station', null, false, 50, 'Solder, flash and calibrate a sensor you take home.'],
  [0, '15:00', '18:00', 'gaming-arena', 'pixel', 'Gaming', 'Rocket Cup: Qualifiers', null, false, 64, 'Three-a-side qualifiers. Top eight go through to tomorrow.'],
  [0, '19:00', '21:30', 'library-lawns', 'resonance', 'Music', 'Battle of the Bands', 'Eight campus bands', true, null, 'Eight bands, fifteen minutes each, one headline slot at stake.'],
  [1, '09:30', '12:30', 'sports-ground', 'pixel', 'Sports', 'Ultimate Frisbee Open', null, false, 120, 'Mixed teams of seven. Turn up solo and we will place you.'],
  [1, '10:00', '13:00', 'workshop-lab', 'binary', 'Workshops', 'Intro to PCB Design', null, false, 50, 'From schematic to board layout in one morning.'],
  [1, '10:30', '12:00', 'seminar-hall-a', 'launchpad', 'Entrepreneurship', 'Pitch in Ninety Seconds', null, false, 60, 'Ninety seconds, three judges, honest feedback.'],
  [1, '11:00', '12:30', 'lecture-hall-101', 'binary', 'Technology', 'How Search Engines Forget', 'Dr. Ila Marchetti-Rao', false, 200, 'A talk on ranking, decay and what gets left out.'],
  [1, '14:00', '15:30', 'main-auditorium', 'natya', 'Dance', 'Street vs Classical', 'Crew face-off', true, null, 'Two crews trade eight-counts across styles.'],
  [1, '14:30', '16:30', 'seminar-hall-b', 'canvas', 'Art', 'Zine Making Circle', null, false, 40, 'Fold, print and staple an eight-page zine.'],
  [1, '16:00', '18:00', 'gaming-arena', 'pixel', 'Gaming', 'Rocket Cup: Finals', null, true, null, 'Last eight teams, live casting, loud crowd.'],
  [1, '17:00', '18:30', 'main-auditorium', 'canvas', 'Comedy', 'Open Mic: No Attendance', 'Hosted by Ravi Quill', false, null, 'Stand-up about hostels, lab records and group projects.'],
  [1, '19:30', '22:00', 'library-lawns', 'resonance', 'Music', 'The Paper Lanterns, Live', 'The Paper Lanterns', true, null, 'Indie headliners with a full brass section.'],
  [2, '09:00', '12:00', 'seminar-hall-a', 'binary', 'Technology', 'Capture the Flag', null, false, 120, 'Beginner-friendly security puzzles in teams of three.'],
  [2, '10:00', '12:00', 'sports-ground', 'pixel', 'Sports', 'Campus Relay 4 x 400', null, false, 80, 'Departments race for the relay baton.'],
  [2, '11:00', '12:30', 'lecture-hall-101', 'canvas', 'Art', 'Drawing the City', 'Noor Halden', false, 150, 'An illustrator walks through ten years of sketchbooks.'],
  [2, '13:00', '15:00', 'workshop-lab', 'canvas', 'Workshops', 'Screen Print a Poster', null, false, 40, 'Two colours, one squeegee, your own print.'],
  [2, '14:30', '16:30', 'seminar-hall-b', 'launchpad', 'Entrepreneurship', 'Pricing Workshop', null, false, 50, 'Work out what to charge, with real numbers.'],
  [2, '17:30', '19:00', 'open-air-theatre', 'resonance', 'Comedy', 'Improv Night', 'The Unrehearsed', false, null, 'Everything invented from audience suggestions.'],
  [2, '19:30', '22:30', 'library-lawns', 'resonance', 'Music', 'DJ Meridian: Closing Set', 'DJ Meridian', true, null, 'Three hours to end the biggest night of AURA.'],
  [3, '10:00', '12:00', 'lecture-hall-101', 'binary', 'Technology', 'Demo Day', null, true, 200, 'Student teams show what they built this year.'],
  [3, '11:00', '13:00', 'food-court', 'launchpad', 'Food', 'Hostel Kitchen Cook-off', null, false, 60, 'One induction plate, thirty minutes, no recipe.'],
  [3, '15:00', '17:00', 'main-auditorium', 'natya', 'Dance', 'Prize Night', 'All societies', true, null, 'Awards, thanks and the handover to next year.'],
];
export interface SeedOptions { passwordHash: string; startsOn: string; attendees: number; payments: number; now?: Date }

export async function seedAura(d: Db, o: SeedOptions) {
  const r = rng(2026); const now = o.now ?? new Date();
  const day = (n: number) => { const x = new Date(`${o.startsOn}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const at = (n: number, t: string) => new Date(`${day(n)}T${t}:00+05:30`);
  const plus = (t: Date, min: number) => new Date(+t + min * 60_000);
  const fest = (await d.one(`INSERT INTO festivals (slug, name, tagline, kind, starts_on, ends_on) VALUES ('aura','AURA','Annual Campus Festival','demo',$1,$2) RETURNING id`, [day(0), day(3)]))!.id as string;
  await d.q(`INSERT INTO ledger_accounts (festival_id, kind) VALUES ($1,'mock_funding')`, [fest]);

  const venue: Record<string, string> = {}; const checkpoint: Record<string, string> = {};
  for (const [slug, name, desc, loc, area, cat, zone, cap, f, indoor, su, cl] of VENUES) {
    venue[slug] = (await d.one(`INSERT INTO venues (festival_id, slug, name, description, location, area, category, zone, capacity, has_projector, has_audio, has_mics, has_stage, accessible, accessibility_notes, is_indoor, bookable, setup_minutes, cleanup_minutes, map_node) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) RETURNING id`,
      [fest, slug, name, desc, loc, area, cat, zone, cap, f.includes('p'), f.includes('a'), f.includes('m'), f.includes('s'), f.includes('x'), accessNote(slug, f), indoor, bookable(slug), su, cl, mapNode(slug)]))!.id;
    if (zone) checkpoint[slug] = (await d.one('INSERT INTO checkpoints (festival_id, venue_id, name) VALUES ($1,$2,$3) RETURNING id', [fest, venue[slug], ZONE_LABEL[zone]]))!.id;
  }
  await addRooms(d, fest);
  const club: Record<string, string> = {};
  for (const [slug, name, cat] of CLUBS) club[slug] = (await d.one('INSERT INTO clubs (festival_id, slug, name, category, description, contact) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [fest, slug, name, cat, `${name} runs ${cat.toLowerCase()} programming at AURA.`, `${slug}@clubs.example`]))!.id;
  const vendor: { id: string; items: { id: string; name: string; paise: number }[]; acct: string }[] = [];
  for (const [i, [slug, name, cuisine, code, node, items]] of VENDORS.entries()) {
    const id = (await d.one(`INSERT INTO vendors (festival_id, slug, name, cuisine, description, stall_code, map_node, queue_people, queue_updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`, [fest, slug, name, cuisine, `${cuisine} at ${code === 'E1' ? 'the event desk' : `stall ${code}`}.`, code, node, i === 4 ? null : r.int(2, 14), i === 4 ? null : plus(now, -r.int(1, 8))]))!.id;
    const menu = [];
    for (const [n, rupees, cat, veg] of items) menu.push({ id: (await d.one('INSERT INTO vendor_items (vendor_id, name, category, price_paise, is_veg) VALUES ($1,$2,$3,$4,$5) RETURNING id', [id, n, cat, rupees * 100, !!veg]))!.id as string, name: n, paise: rupees * 100 });
    vendor.push({ id, items: menu, acct: (await d.one(`INSERT INTO ledger_accounts (festival_id, kind, vendor_id) VALUES ($1,'vendor_proceeds',$2) RETURNING id`, [fest, id]))!.id });
  }

  const mk = (email: string, fullName: string, role: Role, x: { clubId?: string; vendorId?: string; interests?: string[] } = {}) => createUser(d, { email: `${email}@demo.festos.example`, fullName, role, festivalId: fest, passwordHash: o.passwordHash, isDemo: true, ...x });
  const admin = await mk('admin', 'Lokesh Rao', 'admin');
  await mk('su.president', 'Rhea Menon', 'su_president');
  await mk('su.gensec', 'Arnav Joshi', 'su_gensec');
  await mk('su.cultsec', 'Diya Kapoor', 'su_cultsec');
  const music = await mk('music.club', 'Vikram Sethi', 'club', { clubId: club.resonance });
  const tech = await mk('tech.club', 'Leela Mathew', 'club', { clubId: club.binary });
  const rolls = await mk('rolls.vendor', 'Imran Shaikh', 'vendor', { vendorId: vendor[1].id });
  await mk('dosa.vendor', 'Sudha Raman', 'vendor', { vendorId: vendor[0].id });
  await mk('event.vendor', 'Farah Quadri', 'vendor', { vendorId: vendor[6].id });
  const aanya = await mk('aanya', 'Aanya Krishnan', 'attendee', { interests: ['Music', 'Technology', 'Food'] });
  const kabir = await mk('kabir', 'Kabir Malhotra', 'attendee', { interests: ['Gaming', 'Comedy'] });
  const guard = await mk('security', 'Joseph Kurien', 'security');
  const artist = await mk('guest', 'Drake', 'guest');
  for (const id of Object.values(checkpoint)) await d.q('INSERT INTO checkpoint_assignments VALUES ($1,$2)', [id, guard.id]);

  // ── Programme: every event sits inside an approved booking, so the calendar and schedule agree.
  const eventIds: { id: string; start: Date; end: Date; venue: string; cap: number | null; cat: string; title: string }[] = [];
  const book = async (p: { club: string; venue: string; title: string; cat: string; start: Date; end: Date; heads: number; status: string; purpose?: string; reason?: string; needs?: string; by?: string }) => {
    const v = VENUES.find((x) => x[0] === p.venue)!; const n = p.needs ?? '';
    const id = (await d.one(`INSERT INTO bookings (festival_id, venue_id, club_id, requested_by, title, purpose, category, start_time, end_time, headcount, needs_projector, needs_audio, needs_mics, needs_stage, needs_accessible, setup_minutes, cleanup_minutes, status, decision_reason, decided_by, decided_at, created_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22) RETURNING id`, [fest, venue[p.venue], club[p.club], p.by ?? (p.club === 'resonance' ? music.id : p.club === 'binary' ? tech.id : null), p.title, p.purpose ?? `${p.cat} programme item`, p.cat, p.start, p.end, p.heads, n.includes('p'), n.includes('a'), n.includes('m'), n.includes('s'), n.includes('x'), v[10], v[11], p.status, p.reason ?? null, ['approved', 'rejected'].includes(p.status) ? admin.id : null, ['approved', 'rejected'].includes(p.status) ? plus(now, -2880) : null, plus(now, -r.int(2900, 9000))]))!.id as string;
    await d.q(`INSERT INTO booking_history (booking_id, actor_id, action, note) SELECT $1, requested_by, 'submitted', '' FROM bookings WHERE id=$1`, [id]);
    if (['approved', 'rejected'].includes(p.status)) await d.q('INSERT INTO booking_history (booking_id, actor_id, action, note) VALUES ($1,$2,$3,$4)', [id, admin.id, p.status, p.reason ?? '']);
    return id;
  };
  const publish = async (e: { club: string; venue: string; cat: string; title: string; perf: string | null; feat: boolean; cap: number | null; blurb: string; start: Date; end: Date }) => {
    const v = VENUES.find((x) => x[0] === e.venue)!;
    const b = await book({ ...e, heads: e.cap ?? Math.round(v[7] * 0.7), status: 'approved' });
    const id = (await d.one(`INSERT INTO events (festival_id, club_id, venue_id, booking_id, title, description, category, performer, start_time, end_time, requires_registration, capacity, featured) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`, [fest, club[e.club], venue[e.venue], b, e.title, e.blurb, e.cat, e.perf, e.start, e.end, e.cap !== null, e.cap, e.feat]))!.id as string;
    eventIds.push({ id, start: e.start, end: e.end, venue: e.venue, cap: e.cap, cat: e.cat, title: e.title });
    return id;
  };
  for (const [n, s, e, v, c, cat, title, perf, feat, cap, blurb] of EVENTS) await publish({ club: c, venue: v, cat, title, perf, feat, cap, blurb, start: at(n, s), end: at(n, e) });
  // Two events run around the moment of seeding, so "happening now" has content whatever time the demo is given.
  const hour = new Date(Math.floor(+now / 3_600_000) * 3_600_000);
  await publish({ club: 'canvas', venue: 'exhibition-hall', cat: 'Art', title: 'Living Gallery', perf: 'Canvas Arts Circle', feat: true, cap: null, blurb: 'Student installations that change as people walk through them.', start: plus(hour, -60), end: plus(hour, 300) });
  if (+now < +at(3, '08:00') || +now > +at(3, '14:00')) await publish({ club: 'resonance', venue: 'food-court', cat: 'Music', title: 'Mess 1 Sessions', perf: 'Walk-up acoustic sets', feat: false, cap: null, blurb: 'Three songs each, no amps, bring your own chair.', start: plus(hour, -60), end: plus(hour, 180) });

  // ── Requests that need attention. The first two overlap on purpose.
  await book({ club: 'resonance', venue: 'main-auditorium', title: 'Unplugged Finals', cat: 'Music', purpose: 'Acoustic finals with a seated audience', start: at(3, '10:00'), end: at(3, '12:00'), heads: 420, status: 'pending', needs: 'ams' });
  await book({ club: 'binary', venue: 'main-auditorium', title: 'Hackathon Showcase', cat: 'Technology', purpose: 'Finalist demos and prize giving', start: at(3, '11:00'), end: at(3, '13:00'), heads: 200, status: 'pending', needs: 'pam' });
  await book({ club: 'natya', venue: 'seminar-hall-b', title: 'Choreography Clinic', cat: 'Dance', purpose: 'Small group clinic', start: at(3, '09:00'), end: at(3, '10:30'), heads: 60, status: 'pending', needs: 'as' });
  await book({ club: 'binary', venue: 'lecture-hall-101', title: 'Quantum Evening', cat: 'Technology', start: at(2, '11:00'), end: at(2, '12:30'), heads: 150, status: 'rejected', reason: 'F102 is already hosting Drawing the City at that time.' });
  await book({ club: 'resonance', venue: 'seminar-hall-a', title: 'Songwriters Round', cat: 'Music', start: at(3, '14:00'), end: at(3, '16:00'), heads: 90, status: 'draft' });
  await d.q(`INSERT INTO venue_maintenance (venue_id, start_time, end_time, reason, created_by) VALUES ($1,$2,$3,'Projector lamp replacement',$4)`, [venue['seminar-hall-b'], at(3, '15:00'), at(3, '18:00'), admin.id]);

  // ── Attendees
  const people: { id: string; pass: string; acct: string; wallet: number; name: string }[] = [];
  const acctOf = async (u: string) => (await d.one(`SELECT id FROM ledger_accounts WHERE user_id=$1 AND festival_id=$2`, [u, fest]))!.id as string;
  people.push({ id: kabir.id, pass: kabir.passId!, acct: await acctOf(kabir.id), wallet: 0, name: 'Kabir Malhotra' });
  const interests = ['Music', 'Dance', 'Technology', 'Gaming', 'Entrepreneurship', 'Workshops', 'Sports', 'Art', 'Food', 'Comedy'];
  for (let i = 0; i < o.attendees; i++) {
    const fullName = `${r.pick(FIRST)} ${r.pick(LAST)}`;
    const u = await createUser(d, { email: `attendee${i + 1}@synthetic.festos.example`, fullName, role: 'attendee', festivalId: fest, passwordHash: null, isSynthetic: true, interests: [r.pick(interests), r.pick(interests)] });
    people.push({ id: u.id, pass: u.passId!, acct: await acctOf(u.id), wallet: 0, name: fullName });
  }
  await d.q(`UPDATE users u SET created_at = now() - random() * interval '6 days' FROM festival_memberships m WHERE m.user_id=u.id AND m.festival_id=$1 AND u.is_synthetic`, [fest]);
  for (const e of eventIds) {
    const want = Math.min(e.cap ? Math.floor(e.cap * (0.45 + r.next() * 0.5)) : 0, Math.floor(o.attendees * 0.4));
    const who = new Set<string>(); while (who.size < want) who.add(r.pick(people).id);
    if (want) { await d.q('INSERT INTO event_registrations (event_id, user_id) SELECT $1, unnest($2::uuid[])', [e.id, [...who]]); await d.q('UPDATE events SET registered_count=$2 WHERE id=$1', [e.id, want]); }
    const fav = new Set(people.filter(() => r.chance(0.12)).map((p) => p.id));
    await d.q('INSERT INTO event_favourites (event_id, user_id) SELECT $1, unnest($2::uuid[])', [e.id, [...fav]]);
    await d.q('INSERT INTO itinerary_items (event_id, user_id) SELECT $1, unnest($2::uuid[]) ON CONFLICT DO NOTHING', [e.id, [...new Set([...who, ...fav])]]);
  }

  // Kabir likes gaming, so the finals are always in the demo plan, whatever the random picks above gave.
  for (const table of ['event_favourites', 'itinerary_items']) await d.q(`INSERT INTO ${table} (event_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [eventIds.find((e) => e.title === 'Rocket Cup: Finals')!.id, kabir.id]);

  // ── Financial history. Real ledger postings with past timestamps, so reconciliation covers it.
  const funding = (await d.one(`SELECT id FROM ledger_accounts WHERE festival_id=$1 AND kind='mock_funding'`, [fest]))!.id as string;
  const post = async (kind: string, text: string, from: string, to: string, paise: number, when: Date, by: string) => {
    const t = (await d.one('INSERT INTO ledger_transactions (festival_id, kind, description, created_by, created_at) VALUES ($1,$2,$3,$4,$5) RETURNING id', [fest, kind, text, by, when]))!.id as string;
    await d.q('INSERT INTO ledger_entries (festival_id, transaction_id, account_id, amount_paise, balance_after) VALUES ($1,$2,$3,$4,0),($1,$2,$5,$6,0)', [fest, t, from, -paise, to, paise]);
    return t;
  };
  const span = Math.min(26 * 60, Math.max(120, (+now - +at(0, '09:00')) / 60_000));
  // Activity happens between 08:30 and 23:30 festival time, unless the seed itself runs at night.
  const daytime = (draw: () => Date) => { let d = draw(); for (let i = 0; i < 25; i++, d = draw()) { const m = (Math.floor(+d / 60_000) + 330) % 1440; if (m >= 510 && m < 1410) break; } return d; };
  const times = Array.from({ length: o.payments }, () => daytime(() => plus(now, -Math.max(1, Math.pow(r.next(), 1.6) * span)))).sort((a, b) => +a - +b);
  const paid: { id: string; v: (typeof vendor)[number]; p: (typeof people)[number]; paise: number; when: Date }[] = [];
  for (const when of times) {
    const p = r.chance(0.04) ? people[0] : r.pick(people); const v = r.pick([vendor[0], vendor[0], vendor[1], vendor[1], vendor[1], vendor[2], vendor[3], vendor[3], vendor[4], vendor[5]]);
    const lines = [...new Set([r.pick(v.items), r.pick(v.items)])].map((i) => ({ ...i, qty: r.chance(0.2) ? 2 : 1 }));
    const total = lines.reduce((s, l) => s + l.paise * l.qty, 0);
    if (p.wallet < total) {
      const paise = total > 25000 ? 100000 : r.pick([25000, 50000, 50000, 100000]); const w = plus(when, -r.int(2, 9));
      const t = await post('topup', 'Demo wallet top-up', funding, p.acct, paise, w, p.id); p.wallet += paise;
      await d.q(`INSERT INTO mock_topups (festival_id, user_id, amount_paise, status, idempotency_key, ledger_transaction_id, created_at, settled_at) VALUES ($1,$2,$3,'succeeded',$4,$5,$6,$6)`, [fest, p.id, paise, `seed-${randomToken().slice(0, 20)}`, t, w]);
    }
    p.wallet -= total;
    const ord = (await d.one(`INSERT INTO orders (festival_id, vendor_id, total_paise, status, created_at, paid_at) VALUES ($1,$2,$3,'paid',$4,$4) RETURNING id`, [fest, v.id, total, when]))!.id;
    for (const l of lines) await d.q('INSERT INTO order_items VALUES ($1,$2,$3,$4,$5)', [ord, l.id, l.name, l.paise, l.qty]);
    const pr = (await d.one(`INSERT INTO payment_requests (festival_id, order_id, vendor_id, payer_id, code, amount_paise, status, expires_at, created_at) VALUES ($1,$2,$3,$4,$5,$6,'completed',$7,$7) RETURNING id`, [fest, ord, v.id, p.id, shortCode(7), total, when]))!.id;
    const tok = (await d.one(`INSERT INTO payment_tokens (token_hash, request_id, user_id, vendor_id, amount_paise, status, created_at, expires_at, consumed_at) VALUES ($1,$2,$3,$4,$5,'consumed',$6,$6,$6) RETURNING id`, [sha256(randomToken()), pr, p.id, v.id, total, when]))!.id;
    const t = await post('payment', VENDORS[vendor.indexOf(v)][1], p.acct, v.acct, total, when, p.id);
    const id = (await d.one('INSERT INTO payments (festival_id, order_id, request_id, token_id, ledger_transaction_id, payer_id, vendor_id, amount_paise, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id', [fest, ord, pr, tok, t, p.id, v.id, total, when]))!.id;
    paid.push({ id, v, p, paise: total, when });
  }
  await d.q(`INSERT INTO redemption_attempts (festival_id, vendor_id, outcome, created_at) SELECT festival_id, vendor_id, 'success', created_at FROM payments WHERE festival_id=$1 ORDER BY created_at`, [fest]);
  const rollSales = paid.filter((x) => x.v === vendor[1]);
  for (const [i, x] of rollSales.slice(0, 2).entries()) {
    const t = i === 0 ? await post('refund', 'Refund: Wrong item served', x.v.acct, x.p.acct, x.paise, plus(x.when, 1), admin.id) : null;
    await d.q(`INSERT INTO refunds (festival_id, payment_id, amount_paise, reason, status, requested_by, decided_by, ledger_transaction_id, decided_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [fest, x.id, x.paise, i ? 'Order cancelled after payment' : 'Wrong item served', t ? 'approved' : 'requested', rolls.id, t ? admin.id : null, t, t ? now : null]);
    if (t) await d.q('UPDATE payments SET refunded_paise=$2 WHERE id=$1', [x.id, x.paise]);
  }

  // ── Admissions. Scan rows, admission rows and occupancy counters are written together.
  const enter = async (pass: string, slug: string, when: Date, out?: Date) => {
    await d.q('INSERT INTO admissions (festival_id, pass_id, venue_id, layer, entered_at, exited_at, exit_reason) VALUES ($1,$2,$3,$4,$5,$6,$7)', [fest, pass, venue[slug], slug === 'campus' ? 'campus' : 'venue', when, out ?? null, out ? 'scan' : null]);
    await d.q(`INSERT INTO scans (festival_id, pass_id, checkpoint_id, venue_id, scanner_id, direction, result, created_at) VALUES ($1,$2,$3,$4,$5,'in','approved',$6)`, [fest, pass, checkpoint[slug], venue[slug], guard.id, when]);
    if (out) await d.q(`INSERT INTO scans (festival_id, pass_id, checkpoint_id, venue_id, scanner_id, direction, result, created_at) VALUES ($1,$2,$3,$4,$5,'out','exit_recorded',$6)`, [fest, pass, checkpoint[slug], venue[slug], guard.id, out]);
  };
  const on: string[] = [];
  for (const p of people.slice(1)) {
    if (span > 900 && r.chance(0.4)) { const w = daytime(() => plus(now, -r.int(900, Math.floor(span)))); await enter(p.pass, 'campus', w, plus(w, r.int(90, 400))); }
    if (r.chance(0.85)) { await enter(p.pass, 'campus', daytime(() => plus(now, -Math.ceil(Math.pow(r.next(), 1.3) * 420) - 3))); on.push(p.pass); }
  }
  let k = 0;
  for (const [slug, count] of [['pit', 82], ['library-lawns', 58], ['main-auditorium', 34]] as const) {
    for (let n = count; n > 0 && k < on.length - 5; n--) {
      if (slug === 'pit') await d.q(`UPDATE passes SET zones = zones || '{pit}' WHERE id=$1`, [on[k]]); // Pit places are given person by person.
      await enter(on[k++], slug, plus(now, -r.int(2, 110)));
    }
  }
  // The large dataset also fills the headline venue.
  for (let n = Math.min(Math.floor(1000 * 0.7), Math.floor((on.length - k) * 0.6)); o.attendees > 800 && n > 0; n--) await enter(on[k++], 'main-auditorium', plus(now, -r.int(2, 40)));

  // ── Guests
  const ev = (t: string) => eventIds.find((e) => e.title === t)!;
  const guest = async (name: string, category: 'vip' | 'performer' | 'speaker', title: string, status: string, x: { user?: string; club?: string; notes?: string } = {}) => {
    const e = ev(title); const rep = plus(e.start, -90);
    const id = (await d.one(`INSERT INTO guests (festival_id, club_id, user_id, event_id, name, category, coordinator_name, coordinator_phone, arrival_at, arrival_details, departure_at, departure_details, accommodation, transport, reporting_at, reporting_place, special_requirements, internal_notes, created_by)
      VALUES ($1,$2,$3,$4,$5,$6,'Vikram Sethi','+91 00000 00142',$7,'Demo Airways DA 214, Terminal 1',$8,'Demo Express 1204, 09:40','Campus Guest House, Room 12. Check-in from noon.','White cab, plate DEMO 0042. Driver waits at arrivals.',$9,'Artist Backstage, behind Main Auditorium',$10,$11,$12) RETURNING id`,
      [fest, x.club ? club[x.club] : null, x.user ?? null, e.id, name, category, plus(e.start, -480), plus(e.end, 720), rep, category === 'performer' ? 'Vegetarian meals. Two vocal monitors.' : 'None', x.notes ?? 'Synthetic record for demonstration.', admin.id]))!.id as string;
    await d.q(`INSERT INTO invitations (guest_id, status, invited_at, responded_at, expires_at, token_hash) VALUES ($1,$2,$3,$4,$5,$6)`, [id, status, status === 'draft' ? null : plus(now, -4000), ['accepted', 'declined'].includes(status) ? plus(now, -3000) : null, plus(now, 10_000), status === 'draft' ? null : sha256(randomToken())]);
    if (status !== 'accepted') return;
    const p = (await d.one(`INSERT INTO passes (festival_id, guest_id, holder_name, pass_type, serial, zones, valid_from, valid_until) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, [fest, id, name, category, `${category.slice(0, 3).toUpperCase()}-${shortCode(4)}-${shortCode(4)}`, PASS_ZONES[category], plus(at(0, '00:00'), -720), at(4, '06:00')]))!.id;
    return p as string;
  };
  await guest('Drake', 'performer', 'DJ Meridian: Closing Set', 'accepted', { user: artist.id, club: 'resonance', notes: 'Fee settled outside FestOS.' });
  const ila = await guest('Dr. Ila Marchetti-Rao', 'speaker', 'How Search Engines Forget', 'accepted', { club: 'binary' });
  if (ila) await enter(ila, 'campus', plus(now, -55));
  const tess = await guest('Tess Okonkwo-Lind', 'performer', 'The Paper Lanterns, Live', 'accepted', { club: 'resonance' });
  if (tess) { await enter(tess, 'campus', plus(now, -140)); await enter(tess, 'backstage', plus(now, -120)); }
  await guest('Noor Halden', 'speaker', 'Drawing the City', 'accepted');
  await guest('Ravi Quill', 'performer', 'Open Mic: No Attendance', 'invited');
  await guest('Hon. Asha Verghese-Dunn', 'vip', 'Prize Night', 'invited');
  await guest('Otto Brandvold', 'speaker', 'Demo Day', 'declined', { club: 'binary' });
  await guest('Sana Whitlock', 'vip', 'Prize Night', 'draft');
  await d.q(`UPDATE venues v SET occupancy = (SELECT count(*) FROM admissions a WHERE a.venue_id=v.id AND a.exited_at IS NULL) WHERE v.festival_id=$1`, [fest]);

  // ── Operations
  await d.q(`UPDATE festivals SET bst_minutes=45, bst_set_at=$2, bst_set_by='Resonance Music Club' WHERE id=$1`, [fest, plus(now, -12)]);
  await d.q(`INSERT INTO incidents (festival_id, category, severity, venue_id, location, description, reporter_id, status, created_at) VALUES
    ($1,'technical','medium',$2,'Central Workshop, row 3','Two power strips tripped. Benches 9 to 12 have no power.',$4,'open',$5), ($1,'crowd','high',$3,'Gaming Arena entrance','Queue is blocking the corridor to the fire door.',$4,'in_progress',$6)`, [fest, venue['workshop-lab'], venue['gaming-arena'], guard.id, plus(now, -18), plus(now, -42)]);
  await d.q(`INSERT INTO incidents (festival_id, category, severity, location, description, reporter_id, status, resolution, created_at, resolved_at) VALUES ($1,'lost_found','low','Help desk, Main Gate','Blue backpack handed in.',$2,'resolved','Returned to its owner after ID check.',$3,$4)`, [fest, guard.id, plus(now, -300), plus(now, -240)]);
  await d.q(`INSERT INTO announcements (festival_id, title, body, category, audience, recipients, created_by, created_at) VALUES ($1,'Welcome to AURA','Gates open at 09:00. Water points are beside every help desk.','general','everyone',$2,$3,$4), ($1,'Gaming Arena is busy','Expect a wait at the door. The finals are also on the food court screen.','capacity','attendee',$2,$3,$5)`, [fest, o.attendees + 2, admin.id, plus(now, -900), plus(now, -30)]);
  await d.q(`INSERT INTO notifications (festival_id, user_id, kind, title, body, created_at) SELECT $1::uuid, u, 'announcement:general', 'Welcome to AURA', 'Gates open at 09:00. Water points are beside every help desk.', $3::timestamptz FROM unnest($2::uuid[]) u UNION ALL SELECT $1::uuid, u, 'announcement:capacity', 'Gaming Arena is busy', 'Expect a wait at the door. The finals are also on the food court screen.', $4::timestamptz FROM unnest($5::uuid[]) u`, [fest, [aanya.id, kabir.id, music.id, tech.id, rolls.id, guard.id, artist.id], plus(now, -900), plus(now, -30), [aanya.id, kabir.id]]);
  await d.q(`INSERT INTO notifications (festival_id, user_id, kind, title, body, link) VALUES ($1,$2,'booking','3 booking requests are waiting','Two of them want the Main Auditorium at the same time.','/admin/bookings'), ($1,$2,'incident','high incident','Queue is blocking the corridor to the fire door.','/admin/incidents')`, [fest, admin.id]);
  await d.q(`INSERT INTO activity (festival_id, kind, message, severity, amount_paise, created_at) SELECT * FROM (
      SELECT p.festival_id, 'payment', '₹' || (p.amount_paise / 100) || ' paid at ' || v.name, 'good', p.amount_paise, p.created_at FROM payments p JOIN vendors v ON v.id=p.vendor_id WHERE p.festival_id=$1
      UNION ALL SELECT s.festival_id, 'entry', 'Entry at ' || v.name, 'info', NULL, s.created_at FROM scans s JOIN venues v ON v.id=s.venue_id WHERE s.festival_id=$1 AND s.result='approved'
      UNION ALL SELECT festival_id, 'incident', 'High crowd incident reported: ' || location, 'bad', NULL, created_at FROM incidents WHERE festival_id=$1 AND severity='high'
      UNION ALL SELECT festival_id, 'announcement', 'Announcement: ' || title, 'info', NULL, created_at FROM announcements WHERE festival_id=$1) x(a,b,c,d,e,f) ORDER BY f DESC LIMIT 120`, [fest]);
  await d.q(`INSERT INTO audit_logs (festival_id, actor_id, action, entity, entity_id, meta) VALUES ($1,$2,'festival.seeded','festival',$4,$3)`, [fest, admin.id, { attendees: o.attendees, payments: o.payments, note: 'Generated demonstration data' }, fest]);
  return { festivalId: fest };
}
