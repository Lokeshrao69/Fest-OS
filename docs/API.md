# API

Base path `/api/v1`. JSON in and out.

- **Success:** `{ "data": … }`. **Failure:** `{ "error": { "code", "message", "details", "requestId" } }`
- **Sign-in:** cookie `fest_sid`. Every write also needs the `x-csrf-token` header returned by login and `GET /auth/me`.
- **Festival:** `x-festival-id` selects among festivals you belong to. Others are ignored.
- **Idempotency:** `idempotency-key` (8 to 80 letters, digits, `-` or `_`) is required on routes marked 🔁.
- **Paging:** `limit` and `offset`, where a list is paged.
- **Money:** integer paise. **Times:** ISO 8601.

| Status | Meaning |
|---|---|
| 400 | Invalid input |
| 401, 403 | Not signed in; wrong role, CSRF or origin |
| 402 | `INSUFFICIENT_FUNDS` |
| 404 | Missing, or not yours |
| 409 | A business rule said no: `BOOKING_CONFLICT`, `TOKEN_ALREADY_USED`, `AMOUNT_MISMATCH`, `INVALID_STATE` … |
| 410 | Expired code, order or link |
| 422 | Unrecognised payment code, or an idempotency key reused for something else |
| 429 | Rate limited |
| 503 | Database unavailable; nothing changed |

## Public

| Route | |
|---|---|
| `GET /public/festival`, `/public/events`, `/public/map`, `/public/announcements` | No personal data, cacheable |
| `GET /invitations/:token`, `POST /invitations/:token/accept`, `/decline` | The link is the credential |

## Accounts

| Route | |
|---|---|
| `POST /auth/register`, `/auth/login`, `/auth/logout` | Registration always creates an attendee |
| `GET /auth/me`, `PATCH /auth/me`, `POST /auth/me/password` | |
| `POST /auth/password-reset/request`, `/complete` | An administrator issues the link; no email is sent |
| `GET /auth/demo-accounts` | Demo mode only |

## Venues and bookings

| Route | Who |
|---|---|
| `GET /venues`, `/venues/:id/availability` | Signed in |
| `GET /venues/schedule` | Club, admin |
| `POST /venues`, `PUT /venues/:id`, `POST /venues/:id/admissions` | Admin |
| `GET /venues/maintenance`, `POST /venues/:id/maintenance`, `DELETE /venues/maintenance/:id` | Admin |
| `GET /bookings`, `/bookings/:id`, `POST /bookings/recommendations` | Club (own), admin |
| `POST /bookings`, `PUT /bookings/:id`, `POST /bookings/:id/apply-alternative` | Club |
| `POST /bookings/:id/approve`, `/reject` | Admin. A clash returns 409 with `details.alternatives` |
| `POST /bookings/:id/cancel` | Owning club, admin |

## Events

| Route | Who |
|---|---|
| `GET /events` (`?mine=1`) | Signed in |
| `GET /events/itinerary`, `POST` and `DELETE /events/:id/register`, `PUT` and `DELETE /events/:id/favourite`, `/plan` | Attendee |
| `POST /events`, `PUT /events/:id`, `POST /events/:id/cancel` | Club (own booking), admin |

## Wallet and payments

| Route | Who |
|---|---|
| `GET /wallet`, `/wallet/transactions` | Attendee |
| `POST /wallet/topups` 🔁, `POST /wallet/topups/:id/confirm` | Attendee. `outcome`: success, failure or cancel |
| `POST /vendor/orders` 🔁, `GET /vendor/orders/:id`, `POST /vendor/orders/:id/cancel` | Vendor |
| `GET /payment-requests/:code`, `POST /payment-requests/:id/authorise`, `/withdraw` | Attendee. Authorise returns the one-time token |
| `POST /payments/stall` 🔁 | Attendee. `{ vendorId, items, totalPaise }`: order and pay in one step |
| `POST /payment-requests/:id/pay` 🔁 | Attendee. Pays an order the stall rang up |
| `GET /vendor/orders/waiting`, `POST /vendor/orders/:id/hand-over` | Vendor. Paid orders not handed over yet |
| `POST /payments/redeem` 🔁 | Vendor. `{ token, orderId, amountPaise }` |
| `GET /payments/:id` | Payer, stall, admin |
| `GET /refunds`, `POST /refunds` | Vendor, admin; vendor requests |
| `POST /refunds/:id/approve`, `/reject` | Admin |

## Stalls

| Route | Who |
|---|---|
| `GET /vendors/stalls` | Signed in |
| `GET`, `PUT /vendors/me`; `POST /vendors/me/queue`; `/vendors/me/items` (CRUD); `GET /vendors/me/orders`, `/rejections`, `/analytics` | Vendor |
| `GET`, `POST /vendors`; `POST /vendors/:id/status` | Admin |

## Festival office powers

The administrator and the SU roles share the festival office. Each route checks a power, defined once in `packages/shared/src/constants.ts`. Where a table above says "Admin", the SU roles with the matching power are allowed too.

| Power | Administrator | SU President | SU Gen Sec | SU Cult Sec |
|---|---|---|---|---|
| `overview`, `fest`, `bookings`, `incidents`, `announce`, `bst` | Yes | Yes | Yes | Yes |
| `venues` (venue details and maintenance), `money` (finance, refunds, stalls) | Yes | Yes | Yes | |
| `programme` (guests, and any club's events) | Yes | Yes | | Yes |
| `system` (accounts, settings, audit, security, simulator) | Yes | | | |

Club Presidents hold `bst` and otherwise act only for their own club.

## Guests, passes and entry

| Route | Who |
|---|---|
| `GET /guests/me`, `POST /guests/me/accept`, `/decline` | Guest |
| `GET`, `POST /guests`; `PUT /guests/:id`; `POST /guests/:id/invitations`, `/cancel` | Club (own), `programme` |
| `GET /passes/me` | Signed in |
| `GET /passes` (filters: `search`, `type`, `where`), `POST /passes/:id/revoke`, `/restore`, `/regenerate` | `fest` |
| `POST /passes/:id/readmit` with `{ zone }`: one more entry to a stage already used today | `fest` |
| `GET /passes/tracker`, `GET /passes/:id/scans`, `PUT /passes/:id/access` | `fest` |
| `POST /check-ins`, `/check-outs`; `GET /checkpoints`, `/scans` | Security (assigned entry points), `fest` |

A refused scan is a normal answer: `200` with `{ ok: false, result, message }`.

## Operations

| Route | Who |
|---|---|
| `GET /notifications`, `POST /notifications/read` | Signed in |
| `GET`, `POST /announcements` | `announce` |
| `GET`, `POST /incidents`; `PATCH /incidents/:id` | Signed in (own reports); security and `incidents` manage |
| `GET /admin/overview`, `/analytics`, `/occupancy` | `overview`; money figures only with `money` |
| `GET /admin/reconciliation`, `/ledger` | `money` |
| `GET /admin/audit-logs`, `/security` | Admin |
| `GET`, `POST /admin/users`; `POST /admin/users/:id/role`, `/status`, `/reset-link` | Admin |
| `GET /bst`: how late the concerts are running | Signed in |
| `PUT /bst` | `bst` |
| `GET`, `POST /admin/clubs`; `PUT /admin/staff/:id/checkpoints`; `PUT /admin/festival` | Admin |
| `GET /admin/staff` | `incidents` |
| `GET /admin/exports/{settlements,ledger}`, `/bookings`, `/footfall` | `money`, `bookings`, `fest`; CSV |

Demo mode only, admin: `POST /admin/demo/reset`; `GET /admin/simulation`, `POST /admin/simulation/start`, `GET /admin/simulation/:id/status`, `POST /admin/simulation/:id/{pause,resume,stop,reset}`; `POST /admin/lab/run`.

## Live updates

Socket.IO at `/socket.io`, using the session cookie. The server sends `change` with a `topic`, and the client refetches. Clients cannot choose rooms.

## Health

`GET /healthz` says the process is up. `GET /readyz` says the database answers too.
