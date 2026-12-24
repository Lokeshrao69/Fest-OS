// Load test against the production build and a disposable, large-seeded database. About a minute.
// Usage: npm run build && npm run test:load     Results: docs/load-results.json and the console.
// Expected business refusals (409 and similar) are counted apart from failures (5xx, network errors, timeouts).
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import os from 'node:os';
import dotenv from 'dotenv';
import pg from 'pg';
import { Agent, request } from 'undici';

dotenv.config({ quiet: true });
const PORT = 4200; const BASE = `http://localhost:${PORT}/api/v1`; const SECONDS = Number(process.env.LOAD_SECONDS ?? 6);
const agent = new Agent({ connections: 200, headersTimeout: 30_000, bodyTimeout: 30_000 });
const server = spawn(process.execPath, ['--import', 'tsx', 'scripts/test-server.ts'], { env: { ...process.env, TEST_PORT: String(PORT), TEST_KIND: 'load', TEST_LARGE: '1' }, stdio: 'inherit' });
const stop = () => { server.kill(); };
process.on('exit', stop);
for (let i = 0; ; i++) { try { if ((await request(`http://localhost:${PORT}/readyz`)).statusCode === 200) break; } catch { /* starting */ } if (i > 240) throw new Error('Server did not start'); await new Promise((r) => setTimeout(r, 500)); }

interface User { cookie: string; csrf: string }
interface Res { status: number; ms: number; code: string; data: any } // eslint-disable-line @typescript-eslint/no-explicit-any
async function call(u: User | null, method: string, path: string, body?: unknown, key?: string): Promise<Res> {
  const t = performance.now();
  try {
    const r = await request(BASE + path, { method: method as 'GET', dispatcher: agent, headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(u ? { cookie: u.cookie, 'x-csrf-token': u.csrf } : {}), ...(key ? { 'idempotency-key': key } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const j = await r.body.json().catch(() => null) as { data?: unknown; error?: { code: string } } | null;
    return { status: r.statusCode, ms: performance.now() - t, code: j?.error?.code ?? '', data: j?.data };
  } catch { return { status: 0, ms: performance.now() - t, code: 'NETWORK', data: null }; }
}
async function login(email: string): Promise<User> {
  const r = await request(`${BASE}/auth/login`, { method: 'POST', dispatcher: agent, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'FestOS-demo-2026' }) });
  if (r.statusCode !== 200) throw new Error(`login ${email}: ${r.statusCode}`);
  const set = r.headers['set-cookie']; const cookie = (Array.isArray(set) ? set : [set!]).map((c) => c.split(';')[0]).join('; ');
  return { cookie, csrf: ((await r.body.json()) as { data: { csrfToken: string } }).data.csrfToken };
}
const must = (r: Res) => { if (r.status < 200 || r.status > 299) throw new Error(`setup failed: ${r.status} ${r.code}`); return r.data; };
async function pool<T>(items: T[], size: number, fn: (x: T, i: number) => Promise<void>) { let i = 0; await Promise.all(Array.from({ length: size }, async () => { while (i < items.length) { const n = i++; await fn(items[n], n); } })); }
async function during(seconds: number, clients: number, fn: (client: number) => Promise<void>) { const end = performance.now() + seconds * 1000; await Promise.all(Array.from({ length: clients }, async (_, c) => { while (performance.now() < end) await fn(c); })); }

interface Row { name: string; clients: number; requests: number; perSecond: number; p50: number; p95: number; p99: number; max: number; ok: number; refused: number; errors: number; codes: Record<string, number> }
const rows: Row[] = [];
async function measure(name: string, clients: number, run: (record: (r: Res) => void) => Promise<void>) {
  const all: Res[] = []; const t = performance.now(); await run((r) => all.push(r)); const s = (performance.now() - t) / 1000; const ms = all.map((r) => r.ms).sort((a, b) => a - b); const q = (p: number) => Math.round((ms[Math.min(ms.length - 1, Math.floor(ms.length * p))] ?? 0) * 10) / 10;
  const codes: Record<string, number> = {}; for (const r of all) if (r.status >= 400 || !r.status) codes[`${r.status} ${r.code}`] = (codes[`${r.status} ${r.code}`] ?? 0) + 1;
  const row = { name, clients, requests: all.length, perSecond: Math.round(all.length / s), p50: q(0.5), p95: q(0.95), p99: q(0.99), max: q(1), ok: all.filter((r) => r.status >= 200 && r.status < 300).length, refused: all.filter((r) => r.status >= 400 && r.status < 500).length, errors: all.filter((r) => !r.status || r.status >= 500).length, codes };
  rows.push(row); console.log(`${name}: ${row.requests} requests, ${row.perSecond}/s, p50 ${row.p50} ms, p95 ${row.p95} ms, ${row.ok} ok, ${row.refused} refused, ${row.errors} errors`, codes); return row;
}
const facts: { check: string; expected: number; actual: number; ok: boolean }[] = [];
const fact = (check: string, expected: number, actual: number) => { facts.push({ check, expected, actual, ok: expected === actual }); };

const D = '@demo.festos.example'; const [admin, club, vendor, guard] = await Promise.all(['admin', 'music.club', 'rolls.vendor', 'security'].map((n) => login(n + D)));
const url = new URL(process.env.TEST_DATABASE_URL!); url.pathname = '/festos_load_test'; const db = new pg.Client(url.href); await db.connect();
const people: User[] = [];
await pool(Array.from({ length: 60 }, (_, i) => i), 8, async (i) => { const email = `load${i}@synthetic.festos.example`; must(await call(null, 'POST', '/auth/register', { fullName: `Load Tester ${i}`, email, password: 'FestOS-demo-2026', interests: [] })); people.push(await login(email)); });
await pool(people, 20, async (p) => { const t = must(await call(p, 'POST', '/wallet/topups', { amountPaise: 1_000_000 }, randomUUID())); must(await call(p, 'POST', `/wallet/topups/${t.id}/confirm`, { outcome: 'success' })); });
const item = (must(await call(vendor, 'GET', '/vendors/me/items')) as { id: string; pricePaise: number; available: boolean }[]).find((i) => i.available)!;
/** Order, review and authorise: everything before the scan. */
async function authorise(p: User) { const o = must(await call(vendor, 'POST', '/vendor/orders', { items: [{ itemId: item.id, quantity: 1 }] }, randomUUID())); const r = must(await call(p, 'GET', `/payment-requests/${o.code}`)); const a = must(await call(p, 'POST', `/payment-requests/${r.id}/authorise`, {})); return { token: a.token as string, orderId: o.orderId as string, amountPaise: o.totalPaise as number }; }
const redeem = (x: Awaited<ReturnType<typeof authorise>>) => call(vendor, 'POST', '/payments/redeem', x, randomUUID());

await measure('Public schedule reads', 50, (rec) => during(SECONDS, 50, async () => rec(await call(null, 'GET', '/public/events'))));
await measure('Signed-in schedule reads', 50, (rec) => during(SECONDS, 50, async (c) => rec(await call(people[c], 'GET', '/events'))));
await measure('Command centre overview (coalesced for 1 s)', 20, (rec) => during(SECONDS, 20, async () => rec(await call(admin, 'GET', '/admin/overview'))));

{ // 40 time slots, five clashing requests for each. Exactly one per slot may be approved.
  const venue = (must(await call(club, 'GET', '/venues')) as { id: string; slug: string }[]).find((v) => v.slug === 'seminar-hall-a')!; const ids: string[] = []; const base = Math.ceil(Date.now() / 86_400_000) * 86_400_000 + 20 * 86_400_000;
  await pool(Array.from({ length: 200 }, (_, i) => i), 20, async (i) => { const start = base + (i % 40) * 3 * 3_600_000 + Math.floor(i / 40) * 600_000; ids[i] = must(await call(club, 'POST', '/bookings', { venueId: venue.id, title: `Load ${i}`, purpose: 'Load test request', category: 'Music', startTime: new Date(start).toISOString(), endTime: new Date(start + 3_600_000).toISOString(), headcount: 50, needsProjector: false, needsAudio: false, needsMics: false, needsStage: false, needsAccessible: false, equipmentNotes: '', notes: '', setupMinutes: 0, cleanupMinutes: 0, asDraft: false })).id; });
  const r = await measure('Conflicting booking approvals', 25, (rec) => pool(ids, 25, async (id) => rec(await call(admin, 'POST', `/bookings/${id}/approve`, {})))); fact('Approved bookings across 40 contested slots', 40, r.ok);
}
{ // Scan the stall and pay in one request. Every request is sent twice with the same key, so half of them must be replays.
  const stall = must(await call(vendor, 'GET', '/vendors/me')) as { id: string }; const paid = new Set<string>(); const keys = Array.from({ length: 300 }, () => randomUUID()).flatMap((k) => [k, k]);
  await measure('Scan and pay, each sent twice', 25, (rec) => pool(keys, 25, async (k, i) => { const r = await call(people[Math.floor(i / 2) % 50], 'POST', '/payments/stall', { vendorId: stall.id, items: [{ itemId: item.id, quantity: 1 }], totalPaise: item.pricePaise }, k); if (r.data?.paymentId) paid.add(r.data.paymentId); rec(r); }));
  fact('Payments for 300 baskets sent twice each', 300, paid.size);
}
{ const ready: Awaited<ReturnType<typeof authorise>>[] = []; await pool(Array.from({ length: 300 }, (_, i) => i), 20, async (i) => { ready.push(await authorise(people[i % 50])); }); const r = await measure('Unique payment redemptions', 25, (rec) => pool(ready, 25, async (x) => rec(await redeem(x)))); fact('Unique codes redeemed', 300, r.ok); }
{ const ready: Awaited<ReturnType<typeof authorise>>[] = []; await pool(people.slice(0, 20), 10, async (p) => { ready.push(await authorise(p)); }); const shots = ready.flatMap((x) => Array.from({ length: 20 }, () => x)); const r = await measure('Same code redeemed 20 times at once', 100, (rec) => pool(shots, 100, async (x) => rec(await redeem(x)))); fact('Charges for 20 codes sent 20 times each', 20, r.ok); }
{ const gate = (must(await call(guard, 'GET', '/checkpoints')) as { id: string; name: string }[]).find((c) => c.name === 'Main Gate')!; const creds: string[] = []; await pool(people, 20, async (p) => { creds.push(must(await call(p, 'GET', '/passes/me')).credential); }); let admitted = 0; const shots = creds.flatMap((c) => Array.from({ length: 5 }, () => c));
  await measure('Gate scans, each pass 5 times at once', 50, (rec) => pool(shots, 50, async (credential) => { const r = await call(guard, 'POST', '/check-ins', { credential, checkpointId: gate.id }); if (r.data?.ok) admitted++; rec(r); })); fact('Admissions for 60 passes scanned 5 times each', 60, admitted); }
await measure('Mixed festival traffic', 60, (rec) => during(SECONDS + 4, 60, async (c) => { const p = people[c]; const dice = Math.random(); if (dice < 0.45) rec(await call(null, 'GET', '/public/events')); else if (dice < 0.6) rec(await call(p, 'GET', '/events')); else if (dice < 0.75) rec(await call(p, 'GET', '/wallet')); else if (dice < 0.85) rec(await call(p, 'GET', '/notifications')); else if (dice < 0.88) rec(await call(admin, 'GET', '/admin/overview')); else { const x = await authorise(p).catch(() => null); if (x) rec(await redeem(x)); else rec({ status: 0, ms: 0, code: 'JOURNEY', data: null }); } }));

const n = async (sql: string) => Number((await db.query(sql)).rows[0].n);
fact('Overlapping approved bookings in the database', 0, await n(`SELECT count(*) n FROM venue_holds a JOIN venue_holds b ON a.venue_id = b.venue_id AND a.id < b.id AND a.period && b.period`));
fact('Payments sharing a code', 0, await n('SELECT count(*) n FROM (SELECT token_id FROM payments WHERE token_id IS NOT NULL GROUP BY 1 HAVING count(*) > 1) x'));
fact('Negative wallets', 0, await n(`SELECT count(*) n FROM ledger_accounts WHERE kind = 'attendee_wallet' AND balance_paise < 0`));
fact('Passes inside twice', 0, await n('SELECT count(*) n FROM (SELECT pass_id, layer FROM admissions WHERE exited_at IS NULL GROUP BY 1, 2 HAVING count(*) > 1) x'));
const rec = must(await call(admin, 'GET', '/admin/reconciliation')) as { ok: boolean; totals: { transactions: number } }; fact('Ledger reconciliation failures', 0, rec.ok ? 0 : 1);
const size = (await db.query(`SELECT (SELECT count(*)::int FROM users) users, (SELECT count(*)::int FROM payments) payments, (SELECT count(*)::int FROM ledger_entries) entries, version() v`)).rows[0]; await db.end();
const result = { ranAt: new Date().toISOString(), environment: { cpu: os.cpus()[0].model.trim(), threads: os.cpus().length, memoryGb: Math.round(os.totalmem() / 2 ** 30), os: `${os.type()} ${os.release()}`, node: process.version, postgres: String(size.v).split(' on ')[0], note: 'Load generator, one API process and PostgreSQL shared this machine over loopback. DB_POOL_MAX ' + (process.env.DB_POOL_MAX ?? 20) }, data: { users: size.users, payments: size.payments, ledgerEntries: size.entries, ledgerTransactions: rec.totals.transactions }, scenarios: rows, verification: facts };
writeFileSync('docs/load-results.json', JSON.stringify(result, null, 2) + '\n'); console.table(facts);
const good = facts.every((f) => f.ok) && rows.every((r) => !r.errors); console.log(good ? 'PASS' : 'FAIL'); await agent.close(); stop(); process.exit(good ? 0 : 1);
