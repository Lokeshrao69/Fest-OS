import { env } from '../../apps/api/src/config/env.ts';
import { db, pool } from '../../apps/api/src/database/pool.ts';
import { reconcile } from '../../apps/api/src/modules/wallet/ledger.ts';
import { seedDemo } from '../../apps/api/src/modules/simulation/demo.ts';

// Usage: npm run db:seed [-- --start=YYYY-MM-DD]   |   npm run db:seed:large
if (!env.DEMO_MODE) { console.error('Seeding creates demo accounts. Set DEMO_MODE=true to allow it.'); process.exit(1); }
const start = process.argv.find((x) => x.startsWith('--start='))?.slice(8);
if (start && !/^\d{4}-\d{2}-\d{2}$/.test(start)) { console.error('--start must be YYYY-MM-DD'); process.exit(1); }
const large = process.argv.includes('--large');
const t = Date.now();
const { festivalId } = await seedDemo({ ...(start ? { startsOn: start } : {}), ...(large ? { attendees: 3000, payments: 6000 } : {}) });
await db.q('ANALYZE');
const r = await reconcile(db, festivalId);
console.log(`Seeded AURA in ${((Date.now() - t) / 1000).toFixed(1)}s: ${r.totals.accounts} accounts, ${r.totals.transactions} ledger transactions. Ledger ${r.ok ? 'reconciles' : 'DOES NOT RECONCILE'}.`);
console.log(`Demo password for every account: ${env.DEMO_PASSWORD}`);
await pool.end();
if (!r.ok) process.exit(1);
