# Security and failure note

FestOS assumes phones lie, networks drop and people press buttons twice. The database has the last word. Deeper detail: [ARCHITECTURE.md](ARCHITECTURE.md), [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md). Evidence: [TEST_RESULTS.md](TEST_RESULTS.md).

| # | Threat | What happens |
|---|---|---|
| 1 | **Someone opens another role's page or record** | Every request resolves session, role and club or stall membership on the server. Routes check role, services check ownership, and records of others return 404. Passwords use Argon2id. Sessions are opaque, stored hashed, sent in an `HttpOnly` `SameSite` cookie and revocable at once. Writes need a CSRF token and an allowed origin. Ten failed sign-ins lock that email and address pair for 15 minutes. |
| 2 | **SQL injection, script injection** | All values are bound parameters and all input passes a schema. React escapes output, and the content security policy allows scripts only from our origin. |
| 3 | **Forged QR code** | Passes are signed with HMAC-SHA-256 and contain no personal data. Payment codes are 256-bit random values and only their SHA-256 hash is stored. |
| 4 | **Screenshot or replay of a payment code** | A code is single-use, expires after 60 seconds by default, and is tied to one stall, order and amount. |
| 5 | **Two terminals redeem at once** | Redemption locks the request and code, consumes it, moves the money and writes the receipt in one transaction. The second attempt finds it consumed. A check constraint makes a negative wallet impossible. |
| 6 | **Reply lost, button pressed twice** | The idempotency key commits with the payment. Retrying with the same key returns the original receipt. |
| 7 | **Two administrators approve clashing bookings** | An exclusion constraint rejects the second, including against maintenance windows and direct SQL. |
| 8 | **Same pass scanned twice, or at the wrong door** | Each pass lists the entry points it opens, and the server checks that list on every scan. The pass row is locked and a partial unique index allows one open admission per layer. Stages admit an audience pass once a day, so a pass handed back over the fence is refused. A screenshot of a pass can still be presented first by someone else, so staff should match the name shown. |
| 9 | **Crowd peak** | Pooled connections, timeouts, per-account rate limits, paginated lists, live updates as small hints, and dashboard aggregates shared for one second. Venue counters stop at capacity. |
| 10 | **No network** | The public schedule, map and saved plan still open, labelled with their age. Payments and scans refuse to run. Nothing is shown as paid without the server's confirmation. |
| 11 | **Network returns** | The app looks up unresolved payments by order and shows the real outcome. Sockets reconnect and refetch. |
| 12 | **Database or server stops** | An open transaction rolls back completely. Clients get a 503 saying nothing was changed. A simulation cut off by a restart is marked interrupted. |

**Prevented by the database, and tested under concurrency:** overlapping approved bookings, reuse of a payment code, negative balances, unbalanced ledger entries, duplicate open admissions, occupancy above capacity.

**Reduced, not removed:** password guessing, shared pass screenshots, phishing, and denial of service (application-level rate limits only).

**Outside what this prototype guarantees:**

- The audit log and ledger reject edits through triggers, but the application's database user owns the tables. Someone with that credential could disable the triggers. It is append-only in normal operation, **not tamper-proof**. A real deployment should run the app as a non-owner role and copy audit records elsewhere.
- No independent security review or penetration test has been done.
- There is no two-factor sign-in and no email verification.
- Administrators are trusted: they can issue password reset links, which is recorded.
- Money is simulated. Real funds would need a licensed payment partner and a compliance review.
