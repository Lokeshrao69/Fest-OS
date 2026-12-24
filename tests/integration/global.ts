import pg from 'pg';
export default async function setup() {
  const { adminUrl, workerUrl, WORKERS } = await import('./env.ts');
  const { migrate } = await import('../../apps/api/src/database/migrate.ts');
  const c = new pg.Client(adminUrl); await c.connect();
  const urls = Array.from({ length: WORKERS }, (_, i) => workerUrl(i + 1));
  for (const u of urls) { const name = new URL(u).pathname.slice(1); if (!/^\w+_test$/.test(name)) throw new Error('unsafe test database name'); if (!(await c.query('SELECT 1 FROM pg_database WHERE datname=$1', [name])).rowCount) await c.query(`CREATE DATABASE ${name}`); }
  await c.end();
  await Promise.all(urls.map((u) => migrate(u, { reset: true })));
}
