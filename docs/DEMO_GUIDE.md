# Demo guide

The same stories are in the app under **Demo guide** at `/admin/demo`, with links to each screen.

## Before you start

1. `npm run db:reset` locally, or **Settings → Reset demo data**. Reseed on the day, because the festival's dates centre on the seeding day.
2. `npm run build && npm start`, then open <http://localhost:4000>.
3. Open three windows so sessions stay separate: administrator (normal), club or attendee (private), vendor (another browser or profile).
4. The sign-in page has one-tap demo accounts. Password for all: `FestOS-demo-2026`.

| Role | Email (`@demo.festos.example`) | Person |
|---|---|---|
| Administrator | `admin` | Lokesh Rao |
| SU President | `su.president` | Rhea Menon |
| SU Gen Sec | `su.gensec` | Arnav Joshi |
| SU Cult Sec | `su.cultsec` | Diya Kapoor |
| Club President | `music.club` | Vikram Sethi, Resonance Music Club |
| Club President | `tech.club` | Leela Mathew, Binary Society |
| Vendor | `rolls.vendor` | Imran Shaikh, Roll Republic |
| Vendor | `dosa.vendor` | Sudha Raman, Dosa Junction |
| Vendor, at events | `event.vendor` | Farah Quadri, AURA Event Counter |
| Attendee, empty wallet | `aanya` | Aanya Krishnan |
| Attendee, with history | `kabir` | Kabir Malhotra |
| Security | `security` | Joseph Kurien |
| Guest | `guest` | Drake |

## 1. Room booking

1. Vikram: **Request a venue**, choose the Main Auditorium and a free time. The form checks availability as you type. Submit.
2. Lokesh: **Booking requests**, open it, approve. It appears on the calendar.
3. Leela: request the same time. The form reports the clash and offers alternatives.

## 2. Scan and pay

1. Imran: **Stall** shows the stall's QR, ready to print. It holds this site's address, so print it after hosting. Go back to **Sell**.
2. Aanya: **Wallet → Top up**, ₹500, **Approve demo payment**. Then **Pay a stall**, scan the QR (or type `S2`).
3. Aanya: add a Paneer Kathi Roll, **Pay ₹120**. The wallet drops at once.
4. Imran's screen shows the order with its number, items and first name. **Handed over** clears it.

### Double spending

1. Aanya: top up again if needed.
2. Imran: sell one Paneer Kathi Roll, ₹120. The terminal shows a code.
3. Aanya: enter the code, check the amount, **Show a code for the stall to scan**. (**Pay** would settle it at once.)
4. Imran: scan Aanya's QR or enter the code. Paid. Aanya has ₹120 less.
5. Imran: submit the same code again. Refused.
6. The same code works at events: sign in as `event.vendor` and sell a **Rocket Cup Team Entry**.
7. Lokesh: **Security → Attack lab → Double spending**. Real simultaneous requests: one succeeds. Then **Finance → Reconcile**.

## 3. Guest arrival

1. Lokesh: **Guests → Add guest**, create an invitation, open it as the guest, accept.
2. The pass appears. Copy its code.
3. **Scanner → Main Gate**, submit the code. Approved. Submit again: already inside. Then open **Fest**, find the person, tick **Pit** and save: the same code now opens the pit. An audience pass opens each stage once a day: scan it in and out of the Auditorium, and the next entry is refused until someone presses **Allow one more entry**.
4. The command centre shows the arrival.

## 4. Crowd and capacity

1. Lokesh: **FestPulse → Auditorium near capacity → Start**, then **Watch in the command centre**.
2. The hall turns amber, then red, and entries are refused at capacity.
3. **Map → Main Auditorium → Pause admissions**. Attendees see it paused, and **Other events on soon** suggests other events.
4. A banner marks everything as simulated. **Reset** removes it without touching AURA.

## 5. Network failure

1. At the vendor checkout, tick **Demo: lose the next reply**, then submit a code. The payment commits but the reply is dropped.
2. The terminal says **Payment not confirmed**, not paid.
3. **Check payment** finds the original payment. Nothing is charged twice.
4. For offline mode, open the schedule and your plan once, then switch DevTools to Offline and reload. They still open, and payments refuse to run.

## 6. Two approvals at once

1. **Booking requests** has two that overlap: *Unplugged Finals* and *Hackathon Showcase*.
2. Open one in each of two windows and approve both. One succeeds. The other shows the conflict and alternatives.
3. **Attack lab → Booking race** does it with truly simultaneous requests.

## If something goes wrong

| Problem | Do this |
|---|---|
| Camera blocked or missing | Paste or type the code. Every scanner accepts it |
| Hosted site down | Run locally, as above. It needs no internet |
| Database confused | Settings → Reset demo data |
| Second device fails | Use private windows on one laptop |
| Nothing runs | Show `docs/screenshots` and `docs/TEST_RESULTS.md`, and say that they are recordings |
