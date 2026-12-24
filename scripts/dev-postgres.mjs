// Runs a real PostgreSQL server from npm-distributed binaries, for machines without Docker or a local install.
// Data lives in .pgdata (git-ignored). Ctrl+C stops it.
import EmbeddedPostgres from 'embedded-postgres';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
const port = Number(process.env.PGPORT ?? 5432);
const databaseDir = resolve('.pgdata');
const pg = new EmbeddedPostgres({
  databaseDir, user: 'festos', password: 'festos', port, persistent: true,
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
  postgresFlags: ['-c', 'max_connections=150'],
  onLog: () => {}, onError: (e) => { const s = String(e); if (/FATAL|PANIC/.test(s)) console.error(s); },
});
if (!existsSync(resolve(databaseDir, 'PG_VERSION'))) await pg.initialise();
await pg.start();
for (const name of ['festos', 'festos_test']) {
  try { await pg.createDatabase(name); console.log(`created database ${name}`); } catch { /* already exists */ }
}
console.log(`PostgreSQL ready on postgres://festos:festos@localhost:${port}/festos`);
const stop = async () => { await pg.stop(); process.exit(0); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
setInterval(() => {}, 1 << 30);
