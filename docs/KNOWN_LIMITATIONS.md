# Known limitations

## Not verified

- The compose file has not been run (no Docker on the development machine).
- CI builds the Docker image but does not start it.
- Nothing has been deployed to a public host.
- Camera scanning has not been tried on a physical phone. Browser tests submit codes through the typed fallback.
- Browser tests ran in Chrome only. Safari and Firefox are untested.
- Accessibility was checked with axe, keyboard tests and by eye, not with a screen reader.

## By design

- **Money is simulated.** There is no payment gateway and no payout to stalls.
- **Nothing is sent by email or SMS.** Staff hand over invitation and reset links. Notifications appear inside the app only.
- **A swapped stall QR would send money to the wrong stall.** The attendee sees the stall's name before paying, and refunds need approval. Stalls should keep the printed QR in view.
- **No offline payments or entry.** Both need the server.
- **Each person has one QR for the whole fest.** A screenshot works for whoever arrives first, so staff match the name. A stolen QR can be replaced.
- **Stages admit an audience pass once per fest day** (6 am to 6 am): Auditorium, Library Lawns and Pit. Someone who steps out needs the festival office to allow one more entry. Performers, volunteers and other working passes can come and go, and so can everyone at the Main Gate.
- **Queue times need help from stalls.** Without a recent headcount from the stall and enough recent orders, the app says it does not have enough data.
- **Suggestions are rules, not machine learning.** Each venue and event suggestion states its reasons.
- **People are tracked by scans only.** The Fest page shows where someone was last scanned among five fixed entry points: Main Gate, Auditorium, Library Lawns, Artist Backstage and Pit. Someone who leaves without scanning out still shows as inside until their next scan. Other venues have no scanner and therefore no head count.
- **The pit and backstage count separately.** Entering the pit moves a person out of the Library Lawns count, and they are scanned at the lawns again on the way back, which counts as a return. The entry points cannot be renamed or added to in the app, and the pit's capacity of 100 is a placeholder.
- **BST is one number for the whole fest.** It shows how late the concerts are running and the expected start of the next ones. It does not move bookings or listed times, and it clears 12 hours after the last update.
- **The campus map is a schematic** of BITS Pilani Hyderabad, not a survey. The academic side is enlarged, positions inside the academic block, help desks and emergency exits are placeholders to confirm, and lift access to the upstairs Seminar Hall is unconfirmed, and walking times are approximate. There is no indoor positioning, and a new festival's venues do not appear on it until map positions are assigned in the database.
- **One festival per deployment.** The schema allows more; the public pages show one.

## Technical

- One application process is supported. More would need the work listed under [scaling](ARCHITECTURE.md#scaling).
- Rate limits and FestPulse state live in memory and are lost on restart.
- The audit log is append-only through triggers, not tamper-proof.
- Load was measured with client, server and database on one laptop. See [TEST_RESULTS.md](TEST_RESULTS.md).
- There is no two-factor sign-in, email verification or single sign-on.
- The interface is in English only.
