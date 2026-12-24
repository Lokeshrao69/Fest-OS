import pg from 'pg';
import { env } from '../config/env.ts';
import { log } from '../utilities/logger.ts';

// BIGINT and NUMERIC arrive as strings by default. Money fits far below 2^53; anything larger is a bug, not a value to round.
const toSafe = (v: string) => { const n = Number(v); if (Number.isInteger(n) && !Number.isSafeInteger(n)) throw new Error('integer out of safe range'); return n; };
pg.types.setTypeParser(20, toSafe);
pg.types.setTypeParser(1700, toSafe);
pg.types.setTypeParser(1082, (v) => v); // DATE stays YYYY-MM-DD

export const pool = new pg.Pool({
  connectionString: env.DATABASE_URL, max: env.DB_POOL_MAX, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 5_000,
  statement_timeout: 15_000, idle_in_transaction_session_timeout: 15_000, application_name: 'festos',
});
pool.on('error', (e) => log.error({ err: e }, 'idle database client error'));

const camel = (s: string) => s.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>;
export interface Db {
  q<T = Row>(sql: string, params?: unknown[]): Promise<T[]>;
  one<T = Row>(sql: string, params?: unknown[]): Promise<T | undefined>;
}
export interface Tx extends Db {
  /** Runs only once COMMIT has succeeded. Realtime events go here so clients never hear about rolled-back work. */
  afterCommit(fn: () => void): void;
}
function wrap(client: pg.Pool | pg.PoolClient): Db {
  const q = async <T>(sql: string, params: unknown[] = []) => {
    const r = await client.query({ text: sql, values: params, rowMode: 'array' });
    const names = r.fields.map((f) => camel(f.name));
    return (r.rows as unknown as unknown[][]).map((row) => { const o: Row = {}; names.forEach((n, i) => { o[n] = row[i]; }); return o as T; });
  };
  return { q, one: async <T>(sql: string, params?: unknown[]) => (await q<T>(sql, params))[0] };
}
export const db = wrap(pool);

const RETRYABLE = new Set(['40P01', '40001']); // deadlock, serialization failure
/** One transaction. The whole callback is re-run on deadlock, so it must only touch the database. */
export async function withTx<T>(fn: (tx: Tx) => Promise<T>, attempts = 4): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const client = await pool.connect();
    const hooks: (() => void)[] = [];
    let broken = false;
    try {
      await client.query('BEGIN');
      const result = await fn({ ...wrap(client), afterCommit: (h) => { hooks.push(h); } });
      await client.query('COMMIT');
      for (const h of hooks) { try { h(); } catch (e) { log.error({ err: e }, 'after-commit hook failed'); } }
      return result;
    } catch (e) {
      await client.query('ROLLBACK').catch(() => { broken = true; });
      if (RETRYABLE.has((e as { code?: string }).code ?? '') && attempt < attempts) {
        log.warn({ attempt }, 'retrying transaction after deadlock');
        await new Promise((r) => setTimeout(r, 10 * 2 ** attempt + Math.random() * 20));
        continue;
      }
      throw e;
    } finally { client.release(broken); }
  }
}
