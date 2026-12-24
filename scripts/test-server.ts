// Starts the production build against a disposable database, for end-to-end and load tests.
// The database name always ends in "_test", so a run can never touch development or production data.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import dotenv from 'dotenv';
import pg from 'pg';

dotenv.config({ quiet: true });
const port = process.env.TEST_PORT ?? '4100';
const name = `festos_${process.env.TEST_KIND ?? 'e2e'}_test`;
const base = process.env.TEST_DATABASE_URL;
if (!base) throw new Error('TEST_DATABASE_URL is required. Run: npm run setup');
if (!existsSync(resolve('apps/api/dist/server.js')) || !existsSync(resolve('apps/web/dist/index.html'))) throw new Error('Build first: npm run build');
const admin = new pg.Client(base);
await admin.connect();
if (!(await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [name])).rowCount) await admin.query(`CREATE DATABASE ${name}`);
await admin.end();
const url = new URL(base); url.pathname = `/${name}`;
const env = { ...process.env, NODE_ENV: 'test', DATABASE_URL: url.href, PORT: port, WEB_ORIGINS: `http://localhost:${port}`, DEMO_MODE: 'true', DEMO_PASSWORD: 'FestOS-demo-2026', COOKIE_SECURE: 'false', RATE_LIMIT_PER_MINUTE: '1000000', LOG_LEVEL: 'warn' };
const run = (args: string[]) => new Promise<void>((ok, fail) => spawn(process.execPath, args, { env, stdio: 'inherit' }).on('exit', (c) => (c ? fail(new Error(`${args[0]} exited with ${c}`)) : ok())));
await run(['apps/api/dist/migrate.js', '--reset']);
await run(['apps/api/dist/seed.js', ...(process.env.TEST_LARGE ? ['--large'] : [])]);
const server = spawn(process.execPath, ['apps/api/dist/server.js'], { env, stdio: 'inherit' });
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => { server.kill(); process.exit(0); });
server.on('exit', (c) => process.exit(c ?? 0));
