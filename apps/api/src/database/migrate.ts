import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import pg from 'pg';
import { env, ROOT } from '../config/env.ts';

/** Forward-only SQL migrations. Each file runs once, in one transaction, under an advisory lock. */
export async function migrate(url: string, opts: { reset?: boolean } = {}) {
  const client = new pg.Client(url);
  await client.connect();
  try {
    await client.query('SELECT pg_advisory_lock(727001)');
    if (opts.reset) await client.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())');
    const done = new Map((await client.query('SELECT name, checksum FROM schema_migrations')).rows.map((r) => [r.name, r.checksum]));
    const dir = resolve(ROOT, 'database/migrations');
    const applied: string[] = [];
    for (const name of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
      const sql = readFileSync(resolve(dir, name), 'utf8').replace(/\r\n/g, '\n');
      const checksum = createHash('sha256').update(sql).digest('hex');
      if (done.has(name)) { if (done.get(name) !== checksum) throw new Error(`Migration ${name} changed after it was applied. Add a new migration instead.`); continue; }
      await client.query('BEGIN');
      try { await client.query(sql); await client.query('INSERT INTO schema_migrations (name, checksum) VALUES ($1,$2)', [name, checksum]); await client.query('COMMIT'); }
      catch (e) { await client.query('ROLLBACK'); throw new Error(`${name}: ${(e as Error).message}`, { cause: e }); }
      applied.push(name);
    }
    return applied;
  } finally { await client.end(); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const reset = process.argv.includes('--reset');
  if (reset && env.NODE_ENV === 'production') { console.error('Refusing to reset a production database.'); process.exit(1); }
  migrate(env.DATABASE_URL, { reset }).then((a) => console.log(a.length ? `Applied: ${a.join(', ')}` : 'Database already up to date.'), (e) => { console.error(e.message); process.exit(1); });
}
