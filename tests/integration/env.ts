import dotenv from 'dotenv';
dotenv.config({ quiet: true });
export const WORKERS = 4;
const base = new URL(process.env.TEST_DATABASE_URL ?? 'postgres://festos:festos@localhost:5432/festos_test');
// Hard stop: tests drop the schema, so they may only ever touch databases whose names end in _test.
if (!base.pathname.endsWith('_test')) throw new Error('TEST_DATABASE_URL must point at a database whose name ends in "_test"');
/** Each worker owns a database, so test files run in parallel without seeing each other's rows. */
export const workerUrl = (n: number | string) => { const u = new URL(base); u.pathname = u.pathname.replace(/_test$/, `_w${n}_test`); return u.toString(); };
export const adminUrl = base.toString();
Object.assign(process.env, { DATABASE_URL: workerUrl(process.env.VITEST_POOL_ID ?? 1), NODE_ENV: 'test', DEMO_MODE: 'true', PASS_SECRET: 'test-secret-test-secret-test-secret', RATE_LIMIT_PER_MINUTE: '100000', DEMO_PASSWORD: 'FestOS-demo-2026' });
