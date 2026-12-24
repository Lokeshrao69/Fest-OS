# Deployment

FestOS is one container plus PostgreSQL 14 or newer with the `btree_gist` extension (developed and tested on 18). The container serves the app, API and WebSockets on one port.

> **Not verified here:** the development machine has no Docker, so the image and compose file have not been built. CI builds the image on its first run. No hosted deployment has been made.

## Docker on one machine

```bash
node scripts/setup-env.mjs            # creates .env with a random PASS_SECRET
docker compose up --build             # http://localhost:4000
docker compose run --rm seed          # demo data, in a second terminal
```

The database keeps its data in the `pgdata` volume. The app waits for the database health check and applies migrations when it starts.

## Hosting

Any host that runs a container with HTTPS and WebSockets works, with any managed PostgreSQL.

1. Create a PostgreSQL database and copy its connection string.
2. Create a web service from this repository's `Dockerfile`. Health check path: `/readyz`.
3. Set the variables below.
4. Deploy. Migrations run on start.
5. Load data: demo **or** real festival, below.
6. Open the site on a phone and scan a code to confirm camera and live updates work.

| Variable | Value |
|---|---|
| `DATABASE_URL` | The connection string, with `?sslmode=require` if the provider needs it |
| `PASS_SECRET` | `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Changing it later invalidates every pass |
| `WEB_ORIGINS` | `https://your-domain` |
| `COOKIE_SECURE` | `true` |
| `TRUST_PROXY` | `1` behind one proxy, so rate limits see the real address |
| `DEMO_MODE` | `true` for judging, unset for a real festival |
| `DB_POOL_MAX` | Below the database's connection limit; default 20 |

`NODE_ENV=production` is set in the image. Run one instance: see [scaling](ARCHITECTURE.md#scaling).

### Demo data

```bash
node apps/api/dist/seed.js            # needs DEMO_MODE=true
```

Demo passwords are public, so never use demo mode with real people's data. Reseed near the judging day: the festival's dates centre on the day it is seeded. `--start=YYYY-MM-DD` sets them explicitly.

### A real festival

On an empty database, with `DEMO_MODE` unset, run this once inside the container:

```bash
FESTIVAL_NAME="Spring Fest" FESTIVAL_STARTS_ON=2027-02-11 FESTIVAL_ENDS_ON=2027-02-13 FESTIVAL_CAPACITY=5000 \
ADMIN_NAME="…" ADMIN_EMAIL="…" ADMIN_PASSWORD="…" node apps/api/dist/create-festival.js
```

Locally the same command is `npm run festival:create`. Then sign in and add venues, clubs, stalls and people, in that order. The wallet still holds simulated money.

## Camera access

Browsers allow the camera only on `https://` or `localhost`. A phone opening `http://192.168.x.x:4000` can use everything except the scanner, so use the hosted HTTPS address for phones. Codes can also be pasted or typed.

## Running it

- **Logs:** JSON on stdout, with a request ID that also appears in error responses. Passwords, tokens and cookies are not logged.
- **Backups:** use the provider's point-in-time recovery, and test a restore before the festival.
- **Updates:** deploy the new image. Migrations are forward-only, so restore a backup to go back past one.
- **Shutdown:** on `SIGTERM` the server finishes open requests, for up to 10 seconds.
- **Daily check:** Finance → Reconcile.

## CI

`.github/workflows/ci.yml` runs type checks, lint, all tests against PostgreSQL 18, the browser tests and an image build. It has not run yet, because nothing has been pushed.
