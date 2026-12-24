# Test results

Run on 24 December 2026 on one Windows 11 laptop: Intel i5-12500H (16 threads), 16 GB RAM, Node 24.19, PostgreSQL 18.7. These are observations from that machine, not guarantees.

| Check | Command | Result |
|---|---|---|
| Types: API, web, browser tests | `npm run typecheck` | No errors |
| Lint | `npm run lint` | No errors |
| Unit tests | `npm run test:unit` | 27 of 27 passed |
| Integration tests on real PostgreSQL | `npm run test:integration` | 116 of 116 passed |
| Browser tests on the production build, in Chrome | `npm run test:e2e` | 31 of 31 passed |
| Load test with invariant checks | `npm run test:load` | Passed: 0 errors, 10 of 10 invariants held |
| Runtime dependency audit | `npm audit --omit=dev` | 0 known vulnerabilities |

Tests create and wipe databases whose names must end in `_test`. They refuse any other name.

## Concurrency tests

These use separate database connections through the real API, not mocks.

| Scenario | Outcome |
|---|---|
| 2 administrators approve overlapping bookings at once | 1 approved, 1 refused |
| 10 overlapping approvals at once | 1 approved, 9 refused |
| Overlap written with direct SQL, bypassing the app | Refused by PostgreSQL |
| Approval racing a maintenance window | One wins |
| 1 payment code redeemed many times at once | 1 charge |
| 1 basket paid 8 times at once with one key | 1 charge |
| 6 baskets at once with money for 2 | 2 paid, 4 refused, no leftover orders |
| Paying from the phone while the stall scans the same order | 1 charge |
| Several codes that together exceed the wallet | Only what the balance covers; never negative |
| Concurrent retries with one idempotency key | 1 charge, same receipt for all |
| Unbalanced ledger transaction | Refused at commit |
| Payments, top-ups and refunds mixed together | Ledger reconciles |
| 1 pass scanned at once from several devices | 1 admission |
| More people than places arriving together | Stops exactly at capacity |

Other integration tests cover the role matrix, cross-club and cross-stall access, CSRF, session expiry, sign-in lockout, forged and expired codes, refunds, invitations, socket privacy, all seven simulations, all six attack-lab experiments, and creating a real festival from an empty database.

## Browser tests

Journeys include scan and pay with a lost reply, and paying an order the stall rang up. Others are (booking approval; top-up to replay refusal; guest invitation to arrival; conflicting approvals; ten simultaneous redemptions; lost-reply recovery), plus offline use, role isolation, the attack lab with a simulation, and keyboard use.

Every screen is also opened at 390, 768 and 1440 pixels wide and must have no sideways scrolling, console errors or failed requests. Each is scanned with axe for WCAG 2.1 A and AA problems in light and dark themes. No violations remain. Automated scans find only some accessibility problems.

## Load test

Data: 3,073 accounts, 7,368 payments, 21,600 ledger entries. The load generator, one API process and PostgreSQL all shared the laptop over loopback, with a pool of 20 connections. Raw output: [load-results.json](load-results.json).

| Scenario | Clients | Requests | Per second | Median | p95 | p99 | Accepted | Refused by rule | Errors |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Public schedule | 50 | 6,086 | 1,008 | 48 ms | 61 ms | 71 ms | 6,086 | 0 | 0 |
| Signed-in schedule | 50 | 5,439 | 900 | 55 ms | 65 ms | 72 ms | 5,439 | 0 | 0 |
| Command centre (cached 1 s) | 20 | 7,633 | 1,262 | 15 ms | 20 ms | 54 ms | 7,633 | 0 | 0 |
| Conflicting approvals | 25 | 200 | 310 | 61 ms | 170 ms | 203 ms | 40 | 160 | 0 |
| Scan and pay, each sent twice | 25 | 600 | 350 | 64 ms | 144 ms | 191 ms | 600 | 0 | 0 |
| Payments, one code each | 25 | 300 | 230 | 49 ms | 310 ms | 365 ms | 300 | 0 | 0 |
| Same code 20 times at once | 100 | 400 | 593 | 164 ms | 208 ms | 271 ms | 20 | 380 | 0 |
| Gate scans, 5 per pass at once | 50 | 300 | 561 | 84 ms | 111 ms | 131 ms | 300 | 0 | 0 |
| Mixed traffic | 60 | 6,209 | 611 | 52 ms | 160 ms | 712 ms | 6,209 | 0 | 0 |

"Refused by rule" is a correct 409, for example "already used". The 300 gate scans were all answered, and 60 of them were admissions, one per pass.

After the run, checks against the database found 40 approvals for 40 contested slots, 300 payments for 300 baskets sent twice, 300 and 20 charges for one-time codes, 60 admissions, and no overlaps, reused codes, negative wallets, double entries or ledger mismatches.

### What this does and does not show

- Payments are the slowest path, because each takes several row locks and a durable commit. Mixed traffic has a long tail (p99 712 ms) while writes compete for the pool.
- Clients sent requests back to back, so 60 clients is not 60 people. It is also **not evidence for 10,000 simultaneous users**, which was not tested.
- An earlier run the same day was nearly twice as fast in every scenario, including reads whose code had not changed. The laptop's own state moves these numbers a lot.
- There was no network latency and each scenario lasted seconds. A hosted system will differ, so run the test there.
- The write scenarios have only 200 to 400 requests, so their p99 values are rough.
