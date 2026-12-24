import dotenv from 'dotenv';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { z } from 'zod';

/** Repository root: the nearest ancestor holding database/migrations. Works from source and from dist. */
export const ROOT = (() => {
  let dir = process.cwd();
  while (!existsSync(resolve(dir, 'database/migrations')) && dirname(dir) !== dir) dir = dirname(dir);
  return dir;
})();
dotenv.config({ path: resolve(ROOT, '.env'), quiet: true });

const flag = z.string().optional().transform((v) => v === 'true' || v === '1');
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  WEB_ORIGINS: z.string().default('http://localhost:5173').transform((s) => s.split(',').map((o) => o.trim()).filter(Boolean)),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  DB_POOL_MAX: z.coerce.number().min(2).max(200).default(20),
  PASS_SECRET: z.string().min(32, 'PASS_SECRET must be at least 32 characters. Run: npm run setup'),
  DEMO_MODE: flag, COOKIE_SECURE: flag,
  DEMO_PASSWORD: z.string().min(10).default('FestOS-demo-2026'),
  PAYMENT_TOKEN_TTL_SECONDS: z.coerce.number().min(5).max(600).default(60),
  SESSION_TTL_HOURS: z.coerce.number().min(1).max(168).default(12),
  RATE_LIMIT_PER_MINUTE: z.coerce.number().default(600),
  TRUST_PROXY: z.coerce.number().default(0),
  LOG_LEVEL: z.string().default('info'),
});
const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment:\n' + parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n'));
  process.exit(1);
}
export const env = parsed.data;
