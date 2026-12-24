// Quick end-to-end check against a running server: npx tsx scripts/smoke.ts [baseUrl]
const base = process.argv[2] ?? 'http://localhost:4000';
const PW = process.env.DEMO_PASSWORD ?? 'FestOS-demo-2026';
async function as(email: string) {
  const r = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: `${email}@demo.festos.example`, password: PW }) });
  const cookie = r.headers.get('set-cookie')!.split(';')[0]; const { data } = await r.json() as { data: { csrfToken: string } };
  return async (method: string, path: string, body?: unknown) => { const x = await fetch(`${base}/api/v1${path}`, { method, headers: { cookie, 'content-type': 'application/json', 'x-csrf-token': data.csrfToken, 'idempotency-key': crypto.randomUUID() }, body: body ? JSON.stringify(body) : undefined }); return { status: x.status, body: await x.json() as { data: never; error?: { code: string } } }; };
}
let bad = 0;
const GETS: Record<string, string[]> = {
  admin: ['/admin/overview', '/admin/analytics?hours=24', '/admin/analytics?hours=1', '/admin/occupancy', '/admin/reconciliation', '/admin/ledger', '/admin/audit-logs', '/admin/security', '/admin/users', '/admin/clubs', '/admin/staff', '/admin/simulation', '/bookings', '/guests', '/passes', '/refunds', '/vendors', '/venues', '/venues/maintenance', '/announcements', '/incidents', '/checkpoints', '/scans', '/events', '/notifications', '/auth/me'],
  'music.club': ['/bookings', '/events?mine=1', '/guests', '/venues', '/passes/me', `/venues/schedule?from=${new Date(Date.now() - 864e5).toISOString()}&to=${new Date(Date.now() + 5 * 864e5).toISOString()}`],
  'rolls.vendor': ['/vendors/me', '/vendors/me/items', '/vendors/me/orders', '/vendors/me/analytics', '/vendors/me/rejections', '/refunds', '/vendors/stalls'],
  aanya: ['/wallet', '/wallet/transactions', '/events', '/events/itinerary', '/passes/me', '/vendors/stalls', '/incidents'],
  security: ['/checkpoints', '/scans', '/incidents'], guest: ['/guests/me', '/passes/me'],
};
for (const [who, paths] of Object.entries(GETS)) { const call = await as(who); for (const p of paths) { const r = await call('GET', p); if (r.status !== 200) { bad++; console.log('FAIL', who, p, r.status, r.body.error); } } }
for (const p of ['festival', 'events', 'map', 'announcements']) { const r = await fetch(`${base}/api/v1/public/${p}`); if (r.status !== 200) { bad++; console.log('FAIL public', p, r.status); } }
const admin = await as('admin');
for (const experiment of ['double_spend', 'overspend', 'duplicate_topup', 'booking_race', 'duplicate_checkin', 'token_abuse']) {
  const r = await admin('POST', '/admin/lab/run', { experiment, concurrency: 10 }); const d = r.body.data as { passed: boolean; facts: unknown; shots: unknown } | undefined;
  if (!d?.passed) { bad++; console.log('FAIL lab', experiment, JSON.stringify(r.body).slice(0, 900)); } else console.log('lab ok:', experiment);
}
console.log(bad ? `${bad} problems` : 'smoke test passed'); process.exit(bad ? 1 : 0);
