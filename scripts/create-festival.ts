import { createFestival, newFestivalSchema } from '../apps/api/src/modules/festivals/service.ts';
import { pool } from '../apps/api/src/database/pool.ts';

// Values come from the environment, so the password does not end up in process listings.
const e = process.env;
const input = newFestivalSchema.safeParse({
  name: e.FESTIVAL_NAME, tagline: e.FESTIVAL_TAGLINE, startsOn: e.FESTIVAL_STARTS_ON, endsOn: e.FESTIVAL_ENDS_ON,
  campusCapacity: e.FESTIVAL_CAPACITY ?? 5000, adminName: e.ADMIN_NAME, adminEmail: e.ADMIN_EMAIL, adminPassword: e.ADMIN_PASSWORD,
});
if (!input.success) {
  console.error('Set FESTIVAL_NAME, FESTIVAL_STARTS_ON, FESTIVAL_ENDS_ON, ADMIN_NAME, ADMIN_EMAIL and ADMIN_PASSWORD.\n' + input.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n'));
  process.exit(1);
}
try {
  await createFestival(input.data);
  console.log(`Created "${input.data.name}". Sign in as ${input.data.adminEmail}, then add venues, clubs, stalls and people.`);
} catch (err) { console.error((err as Error).message); process.exitCode = 1; } finally { await pool.end(); }
