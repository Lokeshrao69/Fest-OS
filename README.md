# FestOS

**One campus. One fest. One operating system.**

FestOS runs a campus festival: venue bookings, a cashless wallet, guest passes, gate scanning, crowd levels and a live command centre, for everyone from the organising team to the food stalls.

![Command centre](docs/screenshots/command-centre.png)

## The problem

Festivals for thousands of people are still run on spreadsheets, group chats and paper coupons. Two clubs are promised the same hall. A photocopied coupon buys lunch twice. Nobody knows a venue is full until people are stuck at the door.

## What FestOS does about it

| Problem | Answer |
|---|---|
| Double-booked halls | PostgreSQL itself refuses overlapping approvals, setup time and maintenance included, and FestOS suggests alternatives with reasons |
| Copied coupons | One-time payment codes, tied to a stall, order and amount. Ten terminals sending one code at once make one charge |
| Money that does not add up | A double-entry ledger that can be reconciled on screen at any time |
| Shared passes | Signed QR passes that admit once until the holder leaves |
| Overcrowding | Live occupancy, warnings, a hard stop at capacity and one-tap pausing |
| Campus Wi-Fi | Schedule, map and plan work offline. Payments wait instead of pretending |

### The brief, line by line

| Asked for | Where to see it |
|---|---|
| Roles and login | Nine roles: administrator, SU President, SU Gen Sec, SU Cult Sec, Club President, vendor, security, attendee, guest. Each has its own workspace and server-side permissions |
| Room booking | Club: **Venue calendar**, **Request a venue**. Admin: **Booking requests**. Purpose, time, headcount and requirements included |
| Coupons and wallet | Attendee: **Wallet**. Top up, scan a stall's QR, choose items and pay in one tap. The order appears on the stall's screen. Stalls can also ring up an order or scan a one-time code |
| Guest management | **Guests**: invitations, schedule, travel and stay details. **Scanner**: QR check-in |
| Admin dashboard | **Command centre**: bookings, sales, footfall and pending approvals, live |
| Beyond the brief | **Fest** tracker, **FestPulse** rehearsal, **Attack lab**, campus map with routes, offline schedule |

**Two things to try first:** the **Attack lab** fires real simultaneous attacks at the app and shows what the database says afterwards. **FestPulse** rehearses a busy festival through the real services, in an isolated copy.

| | |
|---|---|
| ![Attack lab](docs/screenshots/attack-lab.png) | ![Booking conflict](docs/screenshots/booking-conflict.png) |
| ![Paid orders at a stall](docs/screenshots/vendor-orders.png) | ![FestPulse](docs/screenshots/festpulse.png) |

<p>
<img src="docs/screenshots/attendee-home.png" width="24%" alt="Attendee home">
<img src="docs/screenshots/attendee-plan.png" width="24%" alt="Attendee plan">
<img src="docs/screenshots/attendee-stall.png" width="24%" alt="Ordering at a stall">
<img src="docs/screenshots/attendee-wallet.png" width="24%" alt="Attendee wallet">
<img src="docs/screenshots/attendee-pass.png" width="24%" alt="Attendee pass">
</p>

All screenshots are of the running app with demo data.

## Run it

You need [Node.js](https://nodejs.org) 22.12 or newer (developed on 24). You do not need to install PostgreSQL.

```bash
npm install
npm run setup         # creates .env with a random secret
npm run db:start      # PostgreSQL on port 5432. Leave it running
```

In a second terminal:

```bash
npm run db:migrate
npm run db:seed       # the fictional AURA festival, centred on today
npm run build
npm start             # http://localhost:4000
```

For development with live reload use `npm run dev` and open <http://localhost:5173>.

- **Your own PostgreSQL:** skip `db:start` and set `DATABASE_URL` in `.env`.
- **Linux or macOS:** if `db:start` cannot find its binaries, npm blocked the package's install script. Allow it with `npm approve-scripts`, or use your own PostgreSQL. `db:start` has only been tried on Windows. The tests also pass on Linux in CI.
- **Docker:** `npm run setup`, `docker compose up --build`, then `docker compose run --rm seed`. CI builds the image, but the compose setup has not been run. See [DEPLOYMENT.md](docs/DEPLOYMENT.md).

### Demo accounts

Password for all: `FestOS-demo-2026`. The sign-in page also has one-tap buttons.

| Role | Email | Can |
|---|---|---|
| Administrator | `admin@demo.festos.example` | Decide bookings, run operations, review money, people and security |
| SU President | `su.president@demo.festos.example` | Everything except accounts, settings, audit and the simulator |
| SU Gen Sec | `su.gensec@demo.festos.example` | Fest, bookings, venues, money, stalls, incidents |
| SU Cult Sec | `su.cultsec@demo.festos.example` | Fest, bookings, guests, incidents. No money |
| Club President | `music.club@demo.festos.example`, `tech.club@…` | Request venues, publish events, invite guests |
| Vendor | `rolls.vendor@demo.festos.example`, `dosa.vendor@…`, `event.vendor@…` | Take orders, redeem codes, manage the menu, request refunds |
| Attendee | `aanya@demo.festos.example`, `kabir@…` | Plan, pay, show a pass, find the way |
| Security | `security@demo.festos.example` | Scan at assigned entry points, handle incidents |
| Guest | `guest@demo.festos.example` | Answer an invitation, see their schedule and pass |

These exist only when `DEMO_MODE=true`. Follow the [demo guide](docs/DEMO_GUIDE.md) for six short stories.

### Settings

`.env.example` lists every variable. The ones that matter:

| Variable | Meaning |
|---|---|
| `DATABASE_URL` | PostgreSQL connection |
| `PASS_SECRET` | Signs passes. Required, at least 32 characters |
| `DEMO_MODE` | Demo accounts, reset, attack lab and FestPulse. Off unless set |
| `WEB_ORIGINS` | Browser origins allowed to call the API |
| `COOKIE_SECURE`, `TRUST_PROXY` | `true` and `1` behind HTTPS |

### Commands

| Command | |
|---|---|
| `npm run db:reset` | **Deletes the database's contents** and reseeds |
| `npm run db:seed:large` | About 3,000 attendees |
| `npm run festival:create` | Start a real festival on an empty database |
| `npm run check` | Types, lint, unit and integration tests, build |
| `npm run test:unit`, `test:integration` | One suite at a time |
| `npm run build && npm run test:e2e` | Browser tests, needs Chrome |
| `npm run build && npm run test:load` | Load test with invariant checks |

Tests need the database running, and use their own `_test` databases.

## How it is built

```mermaid
flowchart LR
  B[React app, installable] -- REST --> A[Express API]
  A -- "something changed" --> B
  A --> D[(PostgreSQL: constraints, locks, ledger)]
```

TypeScript throughout. **Web:** React 19, Vite, Tailwind CSS, TanStack Query, Radix, Recharts, FullCalendar. **API:** Node.js, Express 5, Zod, Socket.IO, `pg` with plain SQL. **Database:** PostgreSQL 18. **Tests:** Vitest, Supertest, Playwright, axe.

One process serves everything from one origin. Live messages say only *what* changed, and the app refetches through normal permissions. More in [ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Does it hold?

Measured on one laptop on 24 December 2026. Details and caveats are in [TEST_RESULTS.md](docs/TEST_RESULTS.md).

- 143 unit and integration tests and 31 browser tests pass.
- 20 payment codes sent 20 times each at once: 400 requests, **20 charges**.
- 200 approvals for 40 contested slots: **40 approved**, no overlaps.
- 60 passes scanned 5 times each at once: **60 admissions**.
- Mixed traffic from 60 clients: 611 requests a second, median 52 ms, p95 160 ms, no errors.
- Scan and pay with 25 clients at once: median 64 ms, p95 144 ms. No basket was charged twice.

Ten thousand simultaneous users was not tested and is not claimed.

## Security

Server-side role and ownership checks, Argon2id passwords, revocable sessions, CSRF protection, hashed one-time tokens, signed passes, rate limits and an append-only audit log. The [security and failure note](docs/SECURITY_AND_FAILURE.md) says what is prevented, what is only reduced, and what is not covered.

## Limits and next steps

Money is simulated, nothing is emailed, and the Docker Compose setup, hosting and a real phone camera are not yet verified. Full list: [KNOWN_LIMITATIONS.md](docs/KNOWN_LIMITATIONS.md).

Next: a licensed payment partner, rotating pass codes, a map editor, email or SMS delivery, campus single sign-on, regional languages, and multi-instance support.

## AI disclosure

This project was built with substantial AI assistance, using Claude Code with Claude Opus 5.6. AI generated the code, tests and documentation from the team's brief, and tested them.

- [What AI did and how it was checked](docs/AI_USAGE.md)
- [Workflow and mistakes found](docs/AI_WORKFLOW.md)
- [Every prompt, verbatim](docs/PROMPT_LOG.md)
- Conversation share link: `<team to add before submission>`

## Documentation

[Architecture](docs/ARCHITECTURE.md) · [Database](docs/DATABASE_SCHEMA.md) · [API](docs/API.md) · [Security](docs/SECURITY_AND_FAILURE.md) · [Deployment](docs/DEPLOYMENT.md) · [Tests](docs/TEST_RESULTS.md) · [Demo](docs/DEMO_GUIDE.md) · [Pitch](docs/PITCH.md) · [Limitations](docs/KNOWN_LIMITATIONS.md)

## License

[MIT](LICENSE)
