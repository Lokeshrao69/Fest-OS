# Database

PostgreSQL 18, using the `btree_gist` extension. The source of truth is [`database/migrations`](../database/migrations).

## Tables

| Area | Tables |
|---|---|
| Identity | `festivals`, `users`, `festival_memberships`, `sessions`, `password_resets`, `clubs`, `club_members` |
| Venues and booking | `venues`, `venue_maintenance`, `bookings`, `venue_holds`, `booking_history` |
| Events | `events`, `event_registrations`, `event_favourites`, `itinerary_items` |
| Money | `ledger_accounts`, `ledger_transactions`, `ledger_entries`, `mock_topups`, `vendors`, `vendor_members`, `vendor_items`, `orders`, `order_items`, `payment_requests`, `payment_tokens`, `payments`, `refunds`, `idempotency_keys`, `redemption_attempts` |
| Entry | `guests`, `invitations`, `passes`, `checkpoints`, `checkpoint_assignments`, `admissions`, `scans` |
| Operations | `announcements`, `notifications`, `incidents`, `activity`, `audit_logs`, `simulation_runs` |

Operational rows carry a `festival_id`. Composite foreign keys such as `(venue_id, festival_id)` make it impossible for a booking or ledger entry to mix two festivals. A role belongs to a membership, not to a user.

## Status lifecycles

| Record | States |
|---|---|
| Booking | draft → pending → approved → completed, or rejected / cancelled |
| Payment request | awaiting → authorised → completed, or cancelled |
| Payment token | active → consumed, or revoked. At most one active per request |
| Order | open → paid, or cancelled. Orders placed by the attendee also get `served_at` when handed over |
| Top-up | pending → succeeded / failed / cancelled |
| Refund | requested → approved / rejected |
| Invitation | draft → invited → accepted / declined, or cancelled |
| Pass | active → revoked. Restoring keeps the same QR. Regenerating, for a stolen code, raises `credential_version` and kills old copies |
| Incident | open → in_progress → resolved |

## Booking overlap

```sql
CONSTRAINT prevent_overlapping_holds
  EXCLUDE USING gist (venue_id WITH =, period WITH &&)
```

`venue_holds` has one row per approved booking and one per maintenance window, written by triggers. A constraint cannot span two tables, so projecting both into one table is what stops a booking racing a maintenance window. `bookings` also carries its own exclusion constraint, `prevent_overlapping_approved_bookings`.

`period` is the event time widened by setup and cleanup minutes, and is half-open `[start, end)`, so one booking may begin exactly when another's cleanup ends. Pending requests may overlap: only approval reserves the room.

## Accounting model

Money is integer paise. Every movement is a transaction with entries that add up to zero. Positive means value held by that account.

| Account | One per | May be negative |
|---|---|---|
| `attendee_wallet` | attendee | No: `no_negative_balance` |
| `vendor_proceeds` | stall | No |
| `mock_funding` | festival | Yes. Its negative balance is all the demo money ever issued |

| Event | mock_funding | attendee_wallet | vendor_proceeds |
|---|---:|---:|---:|
| Top up ₹500 | -50000 | +50000 | |
| Pay ₹120 | | -12000 | +12000 |
| Refund ₹120 | | +12000 | -12000 |

What the database enforces:

1. **Balances move only through entries.** Inserting an entry updates the account in a trigger. Updating `balance_paise` directly raises an error, and accounts open at zero.
2. **Transactions balance.** A deferred trigger checks at `COMMIT` that entries sum to zero and that there are at least two.
3. **Wallets and stalls cannot go negative.**
4. **History is append-only.** Updates and deletes on entries raise an error. Refunds are new transactions.
5. **One payment per order, per request, per one-time token (if one was used) and per ledger transaction,** each by a unique constraint.

### Check it yourself

All three queries must return no rows.

```sql
-- 1. Unbalanced transactions
SELECT transaction_id FROM ledger_entries GROUP BY 1 HAVING sum(amount_paise) <> 0;

-- 2. Cached balance differs from history
SELECT a.id FROM ledger_accounts a LEFT JOIN ledger_entries e ON e.account_id = a.id
GROUP BY a.id HAVING a.balance_paise <> coalesce(sum(e.amount_paise), 0);

-- 3. Negative wallets or stalls
SELECT id FROM ledger_accounts WHERE kind <> 'mock_funding' AND balance_paise < 0;
```

**Finance → Reconcile** runs seven such checks, including "money issued equals confirmed top-ups" and "stall proceeds equal sales minus refunds".

## Admission rules

- `one_active_admission`: a pass can be inside the campus once and inside one venue once.
- An audience pass opens each stage once per fest day. The scan checks past admissions under the pass lock; `admissions.readmit` marks entries that staff have forgiven.
- `occupancy_within_capacity`: occupancy stays between 0 and capacity.
- `venues.occupancy` changes in the same transaction as the admission row, under a lock on the venue.
- "On campus now" counts open admissions. "Entry scans, total" counts every approved entry, so repeat visits add up there only.

## Idempotency

`idempotency_keys` has primary key `(user_id, scope, key)`. The key row commits together with the effect, so a key exists only if the work was done. A concurrent duplicate waits on the primary key and then returns the stored answer. The same key with a different request is refused. Keys are deleted after seven days. After that a repeated redemption is still refused, because the token is consumed.

## Indexes

| Index | Serves |
|---|---|
| `prevent_overlapping_holds` (GiST) | Overlap enforcement and availability lookups |
| `bookings_status_idx`, `bookings_venue_time_idx`, `bookings_club_idx` | Approval queue, venue calendar, a club's own list |
| `events_time_idx`, `events_venue_idx` | Schedule reads, what is on in a venue |
| `ledger_entries_account_idx` (account, id DESC) | Wallet history and the latest running balance |
| `payments_vendor_idx`, `payments_payer_idx`, `payments_festival_idx` | Stall sales, receipts, analytics by time |
| `one_active_admission`, `admissions_active_idx` (partial, open stays) | Entry checks and live occupancy without scanning past visits |
| `notifications_unread_idx` (partial) | The unread badge |
| `one_active_token_per_request` (partial, unique) | Retires the old code when a new one is issued |
| `sessions.token_hash` (unique) | Session lookup on every request |
| `scans_time_idx`, `redemption_attempts_idx`, `audit_time_idx`, `activity_idx` | Newest-first operational feeds |

## Migrations

Plain SQL files run in name order, each in its own transaction, under an advisory lock so several instances can start together. Each file's checksum is stored, and editing an applied file stops the next run with an error. There are no down migrations: fix forward with a new file.

## Seed data

`npm run db:seed` builds **AURA**, a fictional festival centred on today, with fixed pseudo-random data. Money is seeded as real ledger transactions and the script fails if they do not reconcile. `npm run db:seed:large` builds about 3,000 attendees for load tests. Seeding refuses to run unless `DEMO_MODE=true`.

Festivals have a `kind`. `demo` and `simulation` festivals can be deleted as a whole by the reset function. Triggers refuse to delete a `production` festival or its ledger and audit rows.
