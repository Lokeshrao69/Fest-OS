# Architecture

FestOS is a modular monolith: one Express process serves the REST API, the WebSocket endpoint and the built React app from a single origin, backed by one PostgreSQL database.

The guiding rule is that **PostgreSQL decides**. Anything that must never happen (two bookings in one room, a negative wallet, a person inside twice) is made impossible by a constraint or a row lock, not by a check in application code.

## System context

```mermaid
flowchart LR
  A[Attendee phone] --> F
  C[Club President] --> F
  V[Stall operator] --> F
  S[Gate staff with camera] --> F
  G[Guest or performer] --> F
  O[Administrator and SU] --> F
  F[FestOS] --> P[(PostgreSQL)]
  F -. no email, SMS or bank integration .-> X[Outside world]
```

There are no external services. Invitation and reset links are shown to staff, who hand them over themselves. Wallet money is simulated.

## Components

```mermaid
flowchart TB
  subgraph Browser
    UI[React pages] --> Q[TanStack Query]
    Q --> R[REST client: CSRF token, idempotency keys]
    WS[Socket client] -- topic changed --> Q
    SW[Service worker: app shell and public data]
    IDB[(IndexedDB: plan, drafts, unresolved payments)]
  end
  subgraph Node process
    MW[Helmet, origin check, session, CSRF, rate limit, role gate]
    M[Modules: auth, bookings, venues, events, wallet, payments, vendors, guests, passes, check-ins, incidents, notifications, admin, simulation]
    L[Ledger and idempotency primitives]
    IO[Socket.IO rooms]
    MW --> M --> L
    M -- after commit --> IO
  end
  R --> MW
  IO --> WS
  L --> DB[(PostgreSQL)]
  M --> DB
```

| Path | Holds |
|---|---|
| `apps/api/src/modules` | One folder per domain: routes validate and gate, services own the transactions |
| `apps/api/src/security`, `middleware` | Sessions, password hashing, tokens, CSRF, limits, error mapping |
| `apps/web/src` | Pages by role, shared components, offline and live-update code |
| `packages/shared` | Zod schemas, money formatting, venue recommendation and planner logic, used by both sides |
| `database` | Forward-only SQL migrations and seed data |

## Data model

The main relationships. Every table and constraint is described in [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md).

```mermaid
erDiagram
  FESTIVALS ||--o{ FESTIVAL_MEMBERSHIPS : has
  USERS ||--o{ FESTIVAL_MEMBERSHIPS : holds_role
  USERS ||--o{ SESSIONS : signs_in
  CLUBS ||--o{ BOOKINGS : requests
  VENUES ||--o{ BOOKINGS : for
  BOOKINGS ||--o| VENUE_HOLDS : reserves
  VENUE_MAINTENANCE ||--|| VENUE_HOLDS : reserves
  BOOKINGS ||--o| EVENTS : publishes
  LEDGER_TRANSACTIONS ||--|{ LEDGER_ENTRIES : contains
  LEDGER_ACCOUNTS ||--o{ LEDGER_ENTRIES : moves
  VENDORS ||--o{ ORDERS : sells
  ORDERS ||--|| PAYMENT_REQUESTS : asks
  PAYMENT_REQUESTS ||--o{ PAYMENT_TOKENS : authorised_by
  PAYMENT_TOKENS ||--o| PAYMENTS : consumed_by
  PAYMENTS ||--|| LEDGER_TRANSACTIONS : posts
  PAYMENTS ||--o{ REFUNDS : returned_by
  GUESTS ||--|| INVITATIONS : invited_by
  GUESTS ||--o| PASSES : carries
  USERS ||--o{ PASSES : carries
  PASSES ||--o{ ADMISSIONS : enters
  VENUES ||--o{ CHECKPOINTS : guarded_by
  CHECKPOINTS ||--o{ SCANS : records
```

## Authentication

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as API
  participant D as PostgreSQL
  B->>A: POST /auth/login
  A->>D: load user by email
  A->>A: Argon2id verify (against a decoy if unknown)
  A->>D: insert session, storing SHA-256(token)
  A-->>B: HttpOnly SameSite cookie + CSRF token in the body
  B->>A: any write: cookie + x-csrf-token
  A->>D: session, user, role, clubs and stalls in one query
  A->>A: check CSRF, role, then ownership in the service
```

Sessions live in the database, so suspending someone or changing their role ends their access immediately. The CSRF token stays in memory.

## Booking approval

```mermaid
sequenceDiagram
  participant A1 as Admin 1
  participant A2 as Admin 2
  participant S as Booking service
  participant D as PostgreSQL
  par
    A1->>S: approve booking X
  and
    A2->>S: approve overlapping booking Y
  end
  S->>D: X: lock row, advisory lock on the venue, status = approved
  D->>D: trigger inserts X into venue_holds
  S->>D: Y: waits for the venue lock
  D-->>S: X commits
  S->>D: Y: status = approved
  D-->>S: 23P01 exclusion violation, Y rolls back
  S-->>A1: 200 approved
  S-->>A2: 409 BOOKING_CONFLICT with ranked alternatives
```

The service never asks "is this free?" first, because that check would itself be a race. The advisory lock exists only to queue competing approvals and avoid deadlock retries. Without it the exclusion constraint gives the same result, and a test proves that by bypassing the application.

## Paying a stall

The usual way is one request from the attendee's phone. They scan the stall's fixed QR, choose items and press Pay. `POST /payments/stall` creates the order, moves the money and writes the receipt in one transaction, then the stall's screen is told to refresh. The server prices the order itself and refuses if the total differs from the one the attendee saw. If the reply is lost, the same idempotency key returns the same payment. An order the stall rang up is paid the same way through `POST /payment-requests/:id/pay`.

The stall's QR holds only a link to its menu, so copying it is harmless. All three ways to pay end in the same `settle` function.

## One-time codes, scanned by the stall

```mermaid
sequenceDiagram
  participant P as Attendee
  participant V as Stall
  participant S as Payment service
  participant D as PostgreSQL
  V->>S: create order (prices read from the database)
  S-->>V: order code and QR
  P->>S: review, then authorise this exact amount
  S->>D: store SHA-256(token), short expiry
  S-->>P: one-time QR, raw token shown once
  V->>S: redeem(token, order, amount) + Idempotency-Key
  S->>D: insert idempotency key
  S->>D: lock request, then token
  S->>D: check stall, state, expiry, amount
  S->>D: consume token, post ledger entries, record payment
  D->>D: triggers move balances, reject any negative wallet
  D->>D: at COMMIT, reject unbalanced entries
  S-->>V: receipt
  Note over V,S: Reply lost? The same key returns the same receipt.
```

A second redemption of the same code waits on the row lock, then finds the token consumed and gets `409 TOKEN_ALREADY_USED`.

## Check-in

```mermaid
sequenceDiagram
  participant G as Gate phone
  participant S as Scan service
  participant D as PostgreSQL
  G->>S: credential + checkpoint
  S->>S: verify HMAC
  S->>D: is this checkpoint assigned to this scanner?
  S->>D: lock pass, then venues in id order
  S->>S: revoked, expired, zone, already inside, used today, paused, full?
  S->>D: admission row, occupancy + 1, scan record
  S-->>G: approved or the reason, with live occupancy
  S--)G: after commit: "occupancy changed"
```

Campus and venue presence are separate layers. Entering another venue moves a person rather than counting them twice, and leaving campus closes any open venue stay.

## Real-time delivery

Socket messages are hints: `{ topic: "occupancy" }` and nothing else. The client then refetches over REST, where normal authorisation applies. So a missed message costs freshness, never correctness, and nothing private is broadcast. Messages are sent only after `COMMIT`. Rooms are assigned from server-side membership, and clients cannot ask to join one. On reconnect the client refetches everything on screen.

## Offline and recovery

```mermaid
flowchart LR
  N{Network?} -- yes --> L[Live data]
  N -- no --> P[Cached schedule, map, announcements, saved plan]
  N -- no --> D[Booking drafts saved on the device]
  N -- no --> M[Payments and scans refuse to pretend]
  M --> K[Order reference and key kept locally]
  K -- back online --> C[Ask the server what happened]
  C --> R[Paid, or safe to retry with the same key]
```

The service worker caches the app shell and `/api/v1/public/*` only. Balances, passes and payment codes are never stored. Sign-out clears personal data from the device.

## Deployment

```mermaid
flowchart LR
  U[Browsers] -- HTTPS and WSS --> P[Platform TLS proxy]
  P --> N[FestOS container]
  N --> D[(Managed PostgreSQL)]
```

One origin means no cross-site cookies and no CORS setup. Migrations run at start-up under an advisory lock. See [DEPLOYMENT.md](DEPLOYMENT.md).

## Why PostgreSQL

- **Exclusion constraints** express "no two reservations for one venue may overlap" as a rule the database enforces under any concurrency. A unique index cannot express overlap.
- **Row locks and transactions** make "consume this code, move this money, write this receipt" a single event.
- **Check constraints and deferred triggers** keep the ledger correct even if service code has a bug.

## Decisions and trade-offs

| Decision | Reason | Cost |
|---|---|---|
| Modular monolith | One transaction can span orders, ledger and audit | Modules share one deployment |
| SQL through `pg`, no ORM | Locks, exclusion constraints and triggers are the core of the product | More SQL to read |
| Opaque sessions in the database, not JWT | Immediate revocation | One indexed query per request |
| Cached balances plus entries | Fast reads and a constraint to stop overdrafts | Reconciliation must confirm they agree, so it is a screen in the app |
| Socket hints, not payloads | Authorisation lives in one place | One extra request per change |
| No offline payments | A phone cannot prove a balance or rule out a double spend | Stalls need a connection to charge |
| CSS animation instead of Framer Motion | The few transitions needed did not justify the library | Fewer effects available |
| Overview cached for 1 second | Many open dashboards cost one set of aggregates | Up to 1 second stale |

## Scaling

The supported configuration is one application process. Measured results are in [TEST_RESULTS.md](TEST_RESULTS.md).

Correctness does not depend on having one process, since locks and constraints live in PostgreSQL. These parts do, and would need work before adding a second instance:

| Part | Needed |
|---|---|
| Socket rooms | A shared Socket.IO adapter, such as the PostgreSQL one, and sticky sessions |
| Rate limits | A shared store |
| Overview cache | Nothing: each process keeps its own |
| FestPulse engine | Pin to one instance: it lives in process memory |
| Minute-by-minute housekeeping | Repeatable, but should run on one instance |

Multi-instance operation has not been implemented or tested. Limits are listed in [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).
