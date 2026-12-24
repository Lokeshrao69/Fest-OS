# AI workflow

How the work was done, in observable steps. The git history follows the same order.

1. **Read the brief** and inspected the empty repository and the tools on the machine. There was no Docker or local PostgreSQL, so an embedded PostgreSQL 18 was used for development and tests.
2. **Schema first.** Constraints, triggers and the ledger came before any endpoint.
3. **Services, then routes.** Each domain got its transactions, then validation and role gates, then integration tests.
4. **Tried to break it.** Parallel approvals, redemptions and scans were run against real PostgreSQL.
5. **Web app,** role by role, on the finished API.
6. **Looked at it.** Screens were captured at phone and desktop sizes in both themes, and problems fixed.
7. **Browser tests, load test, simulation and attack lab.**
8. **Clean clone check, documentation, final test run.**

## Mistakes found and fixed

| Found by | Problem | Fix |
|---|---|---|
| 10 simultaneous approvals | Deadlock retries caused timeouts | Advisory lock per venue queues approvals; the constraint still decides |
| Database constraint | The seed script overdrew a wallet | Seed spending now follows the balance |
| Browser test | No alternatives shown for the demo conflict, because nothing else could seat 380 people with that equipment | Changed the demo request to 200 people |
| Screen sweep | Sideways scrolling on phones | Layout fixes |
| axe scan | Low contrast, and names that did not match visible labels | Colours and labels fixed |
| Clean clone | Type check failed on browser test files | Separate TypeScript configuration for them |
| Writing the deployment guide | No way to start a real festival without demo mode | Added `festival:create` and club creation, with a test |

## Rules followed

- Results in the documents come from recorded runs. Anything not run is marked as not verified.
- Tests only touch databases whose names end in `_test`.
- Secrets are generated locally and never committed.
- Nothing was pushed or deployed.
