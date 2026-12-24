import { createServer } from 'node:http';
import { env } from './config/env.ts';
import { db, pool } from './database/pool.ts';
import { createApp } from './app.ts';
import { startRealtime, stopRealtime } from './realtime/io.ts';
import { log } from './utilities/logger.ts';
import { completeFinished } from './modules/bookings/service.ts';
import { sendReminders } from './modules/events/routes.ts';
import { markInterrupted, stopEngine } from './modules/simulation/engine.ts';

const server = createServer(createApp());
server.requestTimeout = 30_000;
startRealtime(server);
if (env.DEMO_MODE) log.warn('DEMO_MODE is on: demo accounts and simulation controls are available. Turn it off for a real festival.');

/** Housekeeping. Each job is safe to repeat and a failure waits for the next minute. */
const jobs = setInterval(() => {
  for (const job of [completeFinished, sendReminders, () => db.q('DELETE FROM sessions WHERE expires_at < now()'), () => db.q(`DELETE FROM idempotency_keys WHERE created_at < now() - interval '7 days'`)]) Promise.resolve(job()).catch((err) => log.error({ err }, 'housekeeping failed'));
}, 60_000);

server.listen(env.PORT, () => log.info(`FestOS API on http://localhost:${env.PORT}`));
markInterrupted().catch((err) => log.error({ err }, 'database not reachable yet; requests will return 503 until it is'));

let closing = false;
async function shutdown(signal: string) {
  if (closing) return; closing = true;
  log.info(`${signal}: finishing open requests`);
  setTimeout(() => process.exit(1), 10_000).unref();
  clearInterval(jobs);
  await stopEngine();
  await stopRealtime();
  await new Promise((r) => { server.close(r); server.closeIdleConnections(); });
  await pool.end();
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('unhandledRejection', (err) => log.error({ err }, 'unhandled rejection'));
