# Five-minute pitch

Set up as in [DEMO_GUIDE.md](DEMO_GUIDE.md): Lokesh (admin) in window 1, Vikram (club) and later Aanya (attendee) in window 2, Imran (vendor) in window 3. Top up Aanya's wallet to ₹500 and have the vendor checkout open beforehand. Rehearse twice with a timer.

### 0:00–0:30: Problem

> "Our campus festivals bring together thousands of students, performers, clubs and vendors. Yet the operations behind them still depend on spreadsheets, WhatsApp messages and physical coupons."

> "So two clubs get the same auditorium. A photocopied coupon buys lunch twice. And nobody knows a hall is full until the doors are blocked."

### 0:30–1:00: Solution

*Show the landing page, then the command centre.*

> "FestOS is not another event listing website. It is a complete operating system for running a campus festival. Organisers, attendees, clubs, stalls, gate staff and guests each get their own workspace on one shared set of facts."

### 1:00–1:45: Room booking

*Vikram's request is ready. Lokesh approves it. Then approve Unplugged Finals and try Hackathon Showcase.*

> "Approving a clash is not blocked by an if-statement. PostgreSQL itself refuses two overlapping reservations, setup and cleanup time included. And instead of a dead end, we get alternatives, each with its reason, ready to send to the club."

### 1:45–2:30: Money

*Aanya scans Imran's stall QR, adds a ₹120 roll and pays. ₹500 becomes ₹380 and the order lands on Imran's screen. Then Attack lab → Double spending.*

> "One scan, one tap, and the stall has the order. Stalls can also scan a one-time code, so now we attack that. Many terminals send the same code at the same moment. One charge. The code is consumed, the money moves and the receipt is written in one transaction, so there is no gap to slip through. If the reply gets lost, retrying returns the same receipt."

### 2:30–3:00: Guests

*Open an invitation, accept, scan the pass, scan it again.*

> "One link, one signed pass that lists where this person may go. The second scan is refused with the reason, and so is a door they have no access to."

### 3:00–3:45: Live operations

*Command centre: the arrival and the sale are already there. Open the map.*

> "These numbers come from committed transactions. People on campus and total entries are different numbers here, because someone who leaves for lunch is not two people."

### 3:45–4:30: Innovation

*FestPulse → Auditorium near capacity → watch it. Then show the offline schedule.*

> "FestPulse rehearses the festival before it happens. It drives the same services and database rules in an isolated copy, so organisers can see a hall fill up on Tuesday instead of on Saturday night. And when campus Wi-Fi drops, the schedule and map still open, while payments wait rather than pretend."

### 4:30–5:00: Proof, impact and what's next

*Show the results table.*

> "Our load test sent 20 payment codes, 20 times each, at once: 400 requests, 20 charges. 40 contested slots gave 40 approvals and no overlaps."

> "For our campus that means clubs know where they stand, stalls get paid once and correctly, and organisers see a crowd building while they can still act."

> "Next: a pilot at one real event, a licensed payment partner, and campus single sign-on. FestOS brings the whole festival into one secure, connected system."

## Likely questions

| Question | Answer |
|---|---|
| Is it real money? | No. Simulated top-ups. Real funds need a licensed partner; the ledger would stay |
| Can it handle 10,000 users? | Not tested. We measured one process on a laptop and publish the numbers. Correctness does not depend on load, because it lives in the database |
| Why not Redis or a queue? | One database transaction covers orders, money and audit. Fewer parts can disagree |
| Why no offline payments? | A phone cannot prove its balance or that a code is unused |
| Someone shares a pass screenshot? | The first scan gets in and the second is refused. Stages also admit each pass once a day. Staff match the name, and a stolen QR can be replaced |
| Is the audit log tamper-proof? | No. The app cannot edit it, but a database owner could |
| Did AI build this? | Yes, substantially. Prompts, workflow and checks are in the repository |

## Backup plan

- **No internet:** run it locally. Everything works on `localhost`, including the camera.
- **No camera:** paste codes.
- **Demo stalls for 20 seconds:** go to Attack lab, which needs one click.
- **Laptop fails:** second laptop with the repository installed, and the screenshots as a last resort, described as screenshots.
- **Running late:** drop the guest section, never the money section.
