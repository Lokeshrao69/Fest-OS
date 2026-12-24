# Prompt log

Every prompt the project owner gave the coding assistant, unedited, in order. Automatic tool messages are not prompts and are left out. Any prompts used outside this session are not recorded here; add them below if there were some.

## Prompt 1 (2026-12-24 08:06 UTC): master development instructions

`````markdown
# FESTOS — MASTER DEVELOPMENT INSTRUCTIONS

## 1. Your role and mission

Act as a senior full-stack engineer, software architect, product designer, database engineer, security engineer, QA engineer, DevOps engineer and hackathon product strategist.

Your mission is to design, implement, test, document and prepare for deployment a complete, production-inspired campus festival management platform called **FestOS**.

**Tagline: One campus. One fest. One operating system.**

This is a competitive hackathon project. We are not building a generic college management dashboard or a superficial CRUD application. We are building a genuinely functional festival operating system that could realistically be adopted by a college hosting thousands of attendees across multiple days.

Your goal is to maximise performance across the following judging criteria:

| Criterion | Weight |
|---|---:|
| Completeness of mandatory baseline | 25% |
| Technical quality, concurrency and security | 25% |
| Creativity and innovation | 20% |
| UX and usability | 15% |
| Real-world feasibility and deployability | 10% |
| Presentation and documentation | 5% |

Submission deadline: December 31, 2026.

Aim for an exceptional submission in every category.

Do not stop after writing a plan. Implement the application end to end. Work autonomously wherever possible, make sensible decisions, test your work and continue until the required functionality is operational.

---

## 2. Problem statement

Large campus festivals involve thousands of attendees, multiple clubs, organisers, vendors, performers, guests, venues, volunteers and administrators.

Currently, coordination is fragmented across:

- Google Forms
- Spreadsheets
- WhatsApp groups
- Physical coupons
- Printed guest passes
- Manual room booking systems
- Disconnected payment records
- Manual attendance tracking

This causes double bookings, fraudulent coupons, inaccurate financial records, long queues, overcrowding, poor communication and operational chaos.

FestOS must unify these activities into one secure, real-time platform.

The platform must serve the entire festival lifecycle:

1. Pre-fest planning.
2. Venue allocation.
3. Event scheduling.
4. Guest invitations.
5. Attendee registration.
6. Cashless festival payments.
7. Live crowd monitoring.
8. Emergency communication.
9. Operational administration.
10. Post-fest reconciliation and analytics.

---

## 3. Non-negotiable technical constraints

Use the PERN stack exclusively for core infrastructure:

- PostgreSQL
- Express.js
- React
- Node.js

Use TypeScript throughout the application where practical.

Recommended supporting technologies:

### Frontend

- React
- TypeScript
- Vite
- Tailwind CSS
- shadcn/ui with substantial custom styling
- Radix UI
- Lucide icons
- Framer Motion
- TanStack Query
- React Router
- React Hook Form
- Zod
- Recharts
- FullCalendar
- QR code generation and scanning libraries
- PWA service worker and IndexedDB
- Leaflet, if useful for the campus visualization

### Backend

- Node.js
- Express.js
- TypeScript
- PostgreSQL
- node-postgres or a PostgreSQL-compatible ORM
- Socket.IO
- Zod
- Argon2id or bcrypt
- Helmet
- Secure cookie-based authentication
- Structured logging
- Rate limiting

### Testing and infrastructure

- Vitest
- Supertest
- Playwright
- Docker
- Docker Compose
- GitHub Actions
- k6 or equivalent concurrent HTTP load testing

Open-source libraries are permitted, but implement the core business logic ourselves.

Do not use:

- Firebase
- MongoDB
- A hosted backend-as-a-service as a substitute for Express
- Python backend services
- Real payment gateways
- Real financial transactions
- Real personal data
- Unnecessary blockchain integrations
- External paid AI APIs
- Redis as a mandatory infrastructure dependency

Keep infrastructure simple enough for a university technical team to deploy and maintain.

All payment operations must be explicitly labelled simulated or demo transactions.

---

## 4. Project execution rules

Before implementation:

1. Inspect the existing repository and environment.
2. Create a clear implementation plan.
3. Define a database schema.
4. Establish acceptance criteria for each module.
5. Create the documentation structure.
6. Start implementing immediately.

Throughout development:

- Maintain a live implementation checklist.
- Use clean, modular, maintainable code.
- Avoid premature abstraction and unnecessary microservices.
- Implement a modular monolith with clear service boundaries.
- Run type checking, linting, testing and builds regularly.
- Fix errors before proceeding to dependent modules.
- Do not leave mandatory functionality as TODOs.
- Do not substitute fake frontend data for operational backend functionality.
- Do not create buttons that have no meaningful action.
- Do not claim features are working unless they have been verified.
- Never fabricate benchmark results, security results or test coverage.
- Preserve working features while implementing additional modules.

If a feature proves too complex, prioritise the mandatory baseline and the reliability of the core workflows over optional features.

Make meaningful Git commits after completing stable implementation phases where Git is available.

---

# PRODUCT SPECIFICATION

## 5. User roles and permissions

Implement at least four mandatory roles, preferably six.

### 5.1 Attendee / Student

Permissions:

- Register and log in.
- View festival events and schedules.
- Browse venues and food stalls.
- Purchase simulated coupons or top up a wallet.
- Generate a secure payment QR code.
- View wallet balance and transaction history.
- Manage event registrations.
- View personal digital passes.
- Create a personalised itinerary.
- Receive festival announcements.
- View venue availability and crowd levels.
- Discover less crowded alternatives.
- Report operational issues.

### 5.2 Club / Organiser

Permissions:

- Manage their club profile.
- Create and manage their events.
- Request room and auditorium reservations.
- View booking availability.
- Submit purpose, expected attendance and equipment requirements.
- Track approval status.
- Manage event schedules.
- View relevant guest invitations and performer details.
- Receive booking and schedule notifications.
- Manage their own event-related operational information.

A club must not be able to modify another club's bookings or events.

### 5.3 Vendor

Permissions:

- Manage their own stall profile.
- Set up a menu and item prices.
- Create an order.
- Display the order amount.
- Scan an attendee's QR payment credential.
- Verify and redeem payment tokens through the backend.
- View confirmed and rejected payments.
- View their own sales analytics.
- View transaction and settlement history.
- Report stall availability and queue status.
- Request authorised refunds.

A vendor must never be able to access another vendor's financial data or manually alter attendee wallet balances.

### 5.4 Administrator

Permissions:

- Manage users and roles.
- Approve or reject venue requests.
- Manage venue capacity and resources.
- Manage festival configuration.
- Monitor wallet transactions and revenue.
- Manage vendors.
- Review guest invitations.
- Manage guest passes.
- View live footfall and occupancy.
- Issue festival announcements.
- Monitor security alerts and audit logs.
- Review refund requests.
- View operational incidents.
- Run authorised demonstration simulations.
- Export relevant reports.

### 5.5 Security / Volunteer

Recommended additional role.

Permissions:

- Scan digital entry passes.
- Perform guest and attendee check-in.
- Perform check-out.
- View limited venue capacity information.
- Report incidents.
- Access assigned checkpoints.

Security staff must have no financial or system administration privileges.

### 5.6 Guest / Performer

Recommended restricted role or secure invitation portal.

Permissions:

- Accept or decline invitations.
- View their own pass.
- View event participation details.
- View accommodation, transport and reporting information.
- Contact assigned coordinators.
- View their own itinerary.

Enforce RBAC and resource ownership on the backend. Frontend visibility restrictions alone are not sufficient.

---

## 6. Authentication and account management

Implement a complete authentication system.

Requirements:

- User registration.
- Login and logout.
- Secure password hashing.
- Session persistence.
- Protected API routes.
- Protected frontend routes.
- Role-specific redirects.
- Session expiration.
- Secure password reset flow suitable for a prototype.
- Login rate limiting.
- Password validation.
- Account suspension where applicable.
- Audit logging of sensitive account actions.

Prefer secure HTTP-only cookies for authentication credentials.

Configure Secure, SameSite and CSRF protections appropriately for the deployment topology.

Never store long-lived authentication credentials in localStorage.

Public registration must not allow a user to assign themselves an administrator, vendor, club or security role.

Privileged roles must be assigned by an authorised administrator or created through protected demo seeding.

Provide clearly labelled demo accounts for every implemented role.

Implement a beautiful demo account selector on the login page so judges can rapidly switch between roles. This must use actual authentication against seeded accounts rather than bypassing backend authorisation.

Demo credentials must not be enabled in a real production deployment.

---

# MANDATORY MODULES

## 7. Auditorium and room booking system

Build a complete resource reservation platform.

### 7.1 Venue management

Each venue must support:

- Name.
- Description.
- Location.
- Venue category.
- Maximum capacity.
- Available facilities.
- Projector availability.
- Audio system.
- Microphone availability.
- Stage availability.
- Accessibility information.
- Indoor or outdoor classification.
- Availability status.
- Maintenance periods.
- Setup and cleanup requirements.

Include realistic fictional campus venues such as:

- Main Auditorium.
- Open Air Theatre.
- Lecture Hall 101.
- Seminar Hall A.
- Seminar Hall B.
- Workshop Lab.
- Gaming Arena.
- Sports Ground.
- Food Court.
- Exhibition Hall.

### 7.2 Booking interface

Provide calendar views including:

- Day view.
- Week view.
- Venue-based timeline.
- Available and reserved time blocks.
- Booking status filters.

Booking requests must include:

- Venue.
- Requesting club.
- Event name.
- Event purpose.
- Start time.
- End time.
- Expected headcount.
- Technical requirements.
- Equipment requirements.
- Additional notes.
- Setup and cleanup time when relevant.

Booking status lifecycle:

- Draft.
- Pending.
- Approved.
- Rejected.
- Cancelled.
- Completed.

An organiser must be able to create, modify or cancel a request subject to its current status and permissions.

### 7.3 Approval workflow

Administrators must be able to:

- Review pending requests.
- See existing bookings.
- See capacity and equipment mismatches.
- Approve a valid request.
- Reject with a reason.
- Suggest a different venue or time.
- View booking history.

Notify the requesting club when a decision is made.

Approved room bookings must automatically become unavailable for overlapping time slots.

### 7.4 Database-level conflict prevention

This is a critical judging requirement.

Do not implement conflict prevention using only a SELECT query followed by an INSERT or UPDATE. That pattern is vulnerable to race conditions.

Use PostgreSQL exclusion constraints and transactional integrity.

For example:

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE bookings
ADD CONSTRAINT prevent_overlapping_approved_bookings
EXCLUDE USING gist (
    venue_id WITH =,
    tstzrange(start_time, end_time, '[)') WITH &&
)
WHERE (status = 'approved');
```

Adapt this schema for effective reservation intervals if setup and cleanup buffers are supported.

Requirements:

- Approved reservations cannot overlap.
- Adjacent time slots are allowed.
- Invalid intervals are rejected.
- Concurrent approvals of conflicting bookings cannot both succeed.
- Maintenance blocks must also be respected.
- Capacity validation must occur on the backend.
- Conflict errors must return a useful HTTP 409 response.
- Failed approvals must leave the database consistent.

Write integration tests demonstrating that simultaneously approving two overlapping bookings results in exactly one successful approval.

### 7.5 Smart venue recommendations

Do not merely reject unavailable requests.

Recommend valid alternatives based on:

- Availability.
- Venue capacity.
- Required equipment.
- Requested duration.
- Time displacement.
- Location preference.
- Event category.

Use a deterministic scoring algorithm, not an external AI service.

First filter out unsuitable or unavailable venues, then rank the remaining alternatives.

Show understandable explanations such as:

"Seminar Hall A is available at your requested time, supports your required projector and has capacity for 200 attendees."

Allow organisers to apply an alternative directly to a booking request.

Document and test the recommendation algorithm.

---

## 8. Cashless festival wallet and coupon system

This must be one of the strongest technical modules in the entire project.

The system must support:

- Simulated wallet top-ups.
- Digital coupon purchasing or wallet credits.
- Secure QR-based payments.
- Vendor verification.
- Transaction history.
- Balance tracking.
- Vendor sales records.
- Refunds and reconciliation.
- Protection against forgery.
- Protection against double-spending.

### 8.1 Wallet accounting

Implement wallet balances using integer minor currency units, such as paise, or another explicitly exact numerical representation.

Never use floating-point arithmetic for money.

Create an append-only financial ledger.

Consider a double-entry ledger model with accounts for:

- Attendee wallets.
- Vendor proceeds.
- Mock funding or clearing account.
- Refund clearing account, if required.

If using cached wallet balances, update them atomically with ledger entries in the same database transaction.

Implement ledger reconciliation to verify that balances and accounting entries remain consistent.

Financial history must not be silently modified or deleted.

Refunds must be represented as new compensating transactions.

### 8.2 Mock top-up flow

Provide a polished mock checkout.

Example top-up amounts:

- ₹100.
- ₹250.
- ₹500.
- ₹1,000.

Also support validated custom amounts.

Display an explicit message:

"Demo payment — no real money is transferred."

The mock payment flow should support success, cancellation and simulated failure.

Use idempotency keys to prevent duplicate wallet credits from retries or repeated confirmation requests.

### 8.3 Secure payment request lifecycle

Design the QR payment flow so the attendee explicitly authorises the vendor and amount.

Recommended flow:

1. Vendor creates an order with item details and total cost.
2. Backend creates a payment request.
3. Attendee reviews the vendor name and amount.
4. Attendee authorises the payment.
5. Backend issues a cryptographically secure, short-lived, single-use payment token.
6. Attendee displays the token as a QR code.
7. Vendor scans the QR.
8. Backend validates and redeems the token atomically.
9. Both clients receive confirmed transaction status.
10. A transaction receipt becomes available.

The token must be bound to its intended order, vendor and amount.

It must not allow a vendor to arbitrarily charge an attendee more than they authorised.

### 8.4 QR token security

Do not encode raw wallet credentials, reusable secrets or sensitive personal information inside a QR code.

Use cryptographically secure random opaque tokens, or appropriately signed tokens combined with persistent replay protection.

If using opaque tokens, store a secure hash of the bearer token rather than the raw token wherever practical.

Token attributes should include:

- Unique token identifier.
- User or wallet reference.
- Payment request reference.
- Vendor reference.
- Authorised amount.
- Creation timestamp.
- Expiration timestamp.
- Token status.
- Consumption timestamp.

Use a short expiration period, such as 60 seconds, configurable for the demonstration.

Reject:

- Forged tokens.
- Invalid tokens.
- Expired tokens.
- Previously consumed tokens.
- Tokens presented by an unauthorised vendor.
- Mismatched payment amounts.
- Tokens associated with cancelled payment requests.
- Tokens with insufficient wallet balance.

### 8.5 Atomic redemption

All payment redemptions must execute within a PostgreSQL transaction.

Implement a consistent locking order.

The transaction must:

1. Lock the relevant payment request or token.
2. Confirm its status and expiration.
3. Confirm vendor authorisation.
4. Confirm the authorised amount.
5. Lock required wallet or ledger accounts.
6. Verify sufficient balance.
7. Debit the attendee.
8. Credit the vendor.
9. Insert immutable financial records.
10. Consume the payment token.
11. Mark the payment request complete.
12. Commit.

If any operation fails, roll back the entire transaction.

Emit real-time confirmation events only after a successful database commit.

Prevent negative balances through application logic and appropriate database constraints.

Use unique constraints and idempotency to ensure the same order cannot be charged twice.

Handle deadlocks and retryable database errors carefully.

### 8.6 Required concurrency demonstrations

Implement actual tests for:

- Two simultaneous redemptions of the same token.
- Ten simultaneous redemptions of the same token.
- Multiple different tokens attempting to spend the same insufficient wallet balance.
- Duplicate top-up requests.
- Payment retry after a lost response.
- Replay of a previously consumed token.
- Invalid or expired tokens.
- A vendor trying to redeem another vendor's token.

The same payment token must never successfully debit a wallet twice.

For retries using the original idempotency key, return the original committed result when appropriate instead of creating another payment.

Create a visually impressive admin-only security demonstration that executes actual concurrent API requests against isolated demo data and displays the verified outcomes.

Do not simulate successful security testing through frontend animations.

### 8.7 Vendor POS terminal

Build a mobile and tablet-friendly point-of-sale interface.

Include:

- Item catalogue.
- Product categories.
- Shopping cart.
- Quantity controls.
- Order total.
- Payment request generation.
- Camera-based QR scanner.
- Manual token entry fallback for desktop demonstrations.
- Payment success and failure screens.
- Transaction receipt.
- Recent sales.
- Sales analytics.
- Total simulated revenue.
- Refund request workflow.

Use device camera access only when requested by the user. Provide a functional manual alternative.

Provide immediate but accessible visual feedback for payment confirmation.

---

## 9. Guest and performer management

Create a complete invitation and pass management workflow.

### 9.1 Guest profiles

Include:

- Fictional name.
- Guest category.
- Invitation status.
- Associated event.
- Assigned coordinator.
- Arrival information.
- Departure information.
- Accommodation notes.
- Transport requirements.
- Reporting time.
- Special requirements.
- Internal operational notes.

Use only synthetic personal information in seeded data.

### 9.2 Invitation workflow

Allow organisers or administrators to create invitations.

Invitation statuses:

- Draft.
- Invited.
- Accepted.
- Declined.
- Cancelled.

Generate secure invitation links.

Provide a local demonstration flow for opening an invitation and accepting or declining it without requiring an actual email delivery service.

Never claim emails were sent unless an email integration actually exists.

Generate a pass for accepted and authorised guests.

### 9.3 Digital passes

Create attractive festival passes for:

- Attendees.
- VIP guests.
- Performers.
- Speakers.
- Vendors.
- Volunteers.
- Organisers.

Each pass should display:

- Fest branding.
- Pass holder.
- Pass type.
- Unique identifier.
- Permitted access zones.
- Validity period.
- QR code.
- Current validity status.

The QR code must contain a secure opaque identifier or signed credential rather than sensitive personal information.

Allow authorised users to revoke or regenerate passes.

Provide printable or downloadable pass views if feasible.

### 9.4 Secure check-in

Security staff should be able to scan a pass and receive one of the following results:

- Valid — entry approved.
- Invalid pass.
- Expired pass.
- Revoked pass.
- Already checked in.
- Wrong access zone.
- Venue at capacity.

Support both entry and exit.

Use transactional integrity to prevent simultaneous scans from creating duplicate active admissions.

Do not increment occupancy for repeated scans.

Maintain check-in and check-out history with associated checkpoint and scanner identity.

Use consistent occupancy accounting.

A person's active admission state must be distinguishable from cumulative visits.

Define whether capacity-limited admissions are event-specific, venue-specific or both, and enforce that policy consistently.

### 9.5 Guest logistics hub

Provide a dedicated itinerary view.

Include:

- Arrival.
- Transport arrangements.
- Accommodation.
- Reporting time.
- Performance or speaking slot.
- Venue.
- Coordinator contact information using synthetic demo data.
- Departure.

Allow administrators to update logistics and guests to receive notifications.

---

## 10. Admin command centre

This is the flagship interface of FestOS.

It should look like a sophisticated real-time operations control room designed for a large festival.

Do not make it resemble a generic SaaS admin template.

### Dashboard metrics

Display real backend-derived metrics for:

- Total registered attendees.
- Unique attendees checked in.
- Current venue occupancy.
- Cumulative entry scans.
- Events happening now.
- Upcoming events.
- Pending booking approvals.
- Approved room reservations.
- Simulated wallet top-ups.
- Confirmed stall sales.
- Total vendor proceeds.
- Guest arrivals.
- Security alerts.
- Operational incidents.

Clearly distinguish:

- Wallet funding from actual stall sales.
- Current occupancy from cumulative footfall.
- Unique attendees from total scans.
- Real demo activity from generated simulation activity.

Avoid double-counting in charts.

### Dashboard sections

Include:

- Live activity feed.
- Revenue and transaction charts.
- Footfall over time.
- Venue occupancy.
- Booking approval queue.
- Upcoming event timeline.
- Guest arrival tracker.
- Stall performance.
- Incident and alert panel.
- Campus map.
- System connectivity indicator.

Use meaningful charts and data visualisations.

Every chart should answer a real operational question.

### Real-time updates

Use Socket.IO to deliver updates after database transactions commit.

For example:

- A successful vendor payment updates sales metrics.
- A guest scan updates check-in metrics.
- Booking approval updates venue availability.
- Event changes update attendee schedules.
- Capacity changes trigger relevant warnings.

Authorise socket connections and subscriptions.

Do not broadcast private wallet balances or sensitive guest data to unauthorised clients.

Implement reconnection and authoritative data refetching.

Clients must recover from missed socket messages by fetching current backend state.

PostgreSQL remains the source of truth.

---

# INNOVATION MODULES

## 11. Live smart campus map

Build an interactive, visually compelling campus operations map using a fictional campus layout.

It should display:

- Auditoriums.
- Lecture halls.
- Food stalls.
- Performance areas.
- Sports grounds.
- Entry checkpoints.
- First-aid stations.
- Help desks.
- Accessible routes.
- Emergency exits.

Do not copy a proprietary campus map.

Use an original campus diagram, a custom graphical map or appropriately licensed map resources.

### Dynamic map information

Display:

- Current venue occupancy.
- Capacity percentage.
- Current event.
- Next event.
- Stall status.
- Estimated queue time.
- Operational alerts.

Occupancy status:

- Green: normal.
- Amber: approaching capacity.
- Red: capacity warning.

Thresholds must be configurable.

Always include textual labels or indicators alongside colours for accessibility.

When clicking a venue, show contextual information and relevant actions.

The map should update after actual entry and exit scans.

Do not invent physical location tracking or claim real-time GPS monitoring.

---

## 12. Intelligent crowd and queue management

Implement practical crowd-management features using existing platform data.

### Capacity awareness

- Calculate occupancy from valid entry and exit records.
- Prevent duplicate active check-ins.
- Warn administrators when thresholds are reached.
- Enforce configured venue admission limits.
- Suggest alternative events with available capacity.
- Provide attendee-facing crowd indicators.

### Queue estimation

Implement a transparent, approximate queue estimator based on suitable available signals, such as:

- Recent order volume.
- Vendor-reported queue size.
- Rolling order completion rates.
- Recent transaction throughput.

Do not pretend transaction volume alone accurately reveals queue length.

Label all estimated values as estimates.

If data is insufficient or stale, display "Unavailable" or "Insufficient data" instead of fabricated precision.

Provide vendors with an easy way to update their stall's current queue condition.

### Operational interventions

Allow authorised administrators to:

- Temporarily pause admissions.
- Mark venues or stalls as unavailable.
- Publish alternative event recommendations.
- Issue operational announcements.
- Create and resolve incidents.

This module is a decision-support tool, not a substitute for campus safety personnel.

---

## 13. Personalised Fest Navigator

Build an attendee experience that students would genuinely want to use.

Features:

- Browse events.
- Filter by category.
- Search events.
- Favourite events.
- Register for events where applicable.
- Create a personal festival itinerary.
- Receive schedule reminders.
- Discover events happening now.
- Discover less crowded alternatives.
- View estimated walking times where an original campus path graph supports them.
- Track wallet spending and budget.

Allow attendees to select interests such as:

- Music.
- Dance.
- Technology.
- Gaming.
- Entrepreneurship.
- Workshops.
- Sports.
- Art.
- Food.
- Comedy.

Implement a deterministic recommendation engine.

Recommendations should consider:

- Selected interests.
- Event availability.
- Time conflicts.
- Event popularity where meaningful data exists.
- Venue capacity.
- Registration requirements.

Generate a conflict-free suggested itinerary.

Explain why an event was recommended.

Provide an interface similar to a personalised festival companion rather than a university ERP portal.

---

## 14. FestPulse — live festival simulation engine

This should be one of our most memorable hackathon differentiators.

Create an admin-only simulation mode called **FestPulse**.

Its purpose is to demonstrate how FestOS behaves during a large, busy festival.

### Simulation capabilities

Support controlled generation of:

- Synthetic attendee registrations.
- Entry and exit events.
- Payment requests and redemptions.
- Venue booking requests.
- Competing booking approvals.
- Food stall activity.
- Guest arrivals.
- Capacity warnings.
- Operational incidents.

Include controls for:

- Simulation speed.
- Activity intensity.
- Start.
- Pause.
- Stop.
- Reset.
- Reproducible scenario seed.

### Preconfigured demonstration scenarios

1. Normal festival operations.
2. Peak-hour food court rush.
3. Main auditorium approaching capacity.
4. Conflicting auditorium requests.
5. Duplicate QR redemption attempt.
6. Network interruption and payment recovery.
7. Performer arrival and guest check-in.

### Critical implementation requirements

Simulation activities must use the actual underlying business services and database constraints where appropriate.

Do not merely animate frontend charts.

Keep simulation data isolated from normal demo or operational data using separate festival scopes, datasets or another robust isolation mechanism.

Display a persistent "SIMULATION MODE" indicator.

Simulation resets must never delete unrelated operational data.

Do not expose simulation controls to unauthorised users.

Bound the simulation workload and prevent accidental excessive resource consumption.

Clearly distinguish a simulated crowd scenario from an actual load test.

Load testing must be performed separately and documented with real results.

---

## 15. Network-resilient festival mode

A real festival may suffer from unreliable Wi-Fi and overloaded mobile networks.

Implement FestOS as a Progressive Web App where practical.

### Offline capabilities

Allow attendees to access appropriately cached public data:

- Festival schedule.
- Campus map.
- Public event descriptions.
- Previously saved itinerary.
- Public announcements with timestamps.

Allow organisers to save local booking drafts.

Use IndexedDB or another suitable browser storage mechanism for non-sensitive offline drafts.

Display when information was last synchronised.

Provide explicit status indicators:

- Connected.
- Reconnecting.
- Offline.
- Synchronising.
- Stale data.

### Financial failure handling

Never present an offline payment as authorised or successful.

Vendor payments must require authoritative server verification.

If a network failure occurs after payment submission but before the response is received:

1. Display an uncertain or pending status.
2. Preserve the operation's idempotency key.
3. Retry safely or query the original operation status.
4. Resolve to the actual server-confirmed result.
5. Never debit the wallet a second time.

Do not create insecure offline financial acceptance as a shortcut.

Guest check-in must also distinguish confirmed admissions from unverified offline attempts.

If a manual fallback is provided, document its limitations and the required reconciliation process.

Clear user-specific cached data upon logout as appropriate.

Never cache sensitive API responses indiscriminately.

---

## 16. Announcements and incident management

Implement centralised communication.

Administrators should be able to send announcements to:

- Everyone.
- Attendees.
- Vendors.
- Clubs.
- Guests.
- Volunteers.
- Users associated with a specific event or venue.

Announcement categories:

- Schedule change.
- Venue change.
- General information.
- Capacity warning.
- Operational issue.
- Urgent notice.

Implement in-app notifications with read and unread states.

Add operational incident reporting with:

- Incident category.
- Severity.
- Location.
- Description.
- Reporter.
- Assigned staff member.
- Status.
- Created timestamp.
- Resolution information.

Keep sensitive reports visible only to authorised roles.

---

# UI/UX DESIGN

## 17. Design philosophy

The visual quality of FestOS must be exceptional.

Do not generate a generic AI dashboard.

The experience should combine:

- The sophistication of modern enterprise operations software.
- The energy of a contemporary cultural festival.
- The clarity of excellent fintech software.
- The usability of a polished mobile consumer application.

Take inspiration from the design qualities of products such as Linear, Stripe and modern event-management platforms, without copying their proprietary interfaces.

Create our own distinctive visual identity.

### Brand identity

Name: FestOS.

Tagline: One campus. One fest. One operating system.

Create an original, simple visual mark representing connected people, venues and festival operations.

Suggested visual direction:

- Deep navy or ink backgrounds.
- Warm off-white surfaces.
- Vibrant violet or electric indigo accents.
- Teal for positive operational states.
- Amber for warnings.
- Restrained red for urgent issues.

Use a cohesive token-based design system.

Offer a well-designed light mode and dark mode if time allows.

### Typography

Use a modern, professional typeface such as:

- Inter.
- Geist.
- Manrope.

Use a monospace font for:

- Transaction identifiers.
- Logs.
- Operational metrics where appropriate.

Create strong typographic hierarchy.

Avoid unnecessarily oversized headings and tiny unreadable dashboard text.

### Avoid common AI-generated UI mistakes

Do not use:

- Excessive gradients.
- Glassmorphism everywhere.
- Random glowing borders.
- Huge empty hero sections.
- Excessive rounded cards.
- Decorative statistics without meaning.
- Unnecessary badges.
- Excessive animations.
- Generic purple gradient backgrounds.
- Placeholder text.
- Fake charts.
- Redundant headings.
- Large amounts of explanatory filler.
- Every page having exactly the same card layout.

Use intentional whitespace, strong alignment, meaningful visual hierarchy and high-quality original or properly licensed assets.

Do not add decorative elements that do not provide value.

---

## 18. Role-specific visual experiences

### Attendee application

Mobile-first.

It should feel like a premium festival companion app.

Include:

- Personalised festival home screen.
- Featured events.
- Happening now section.
- Personal itinerary.
- Digital wallet.
- Quick QR payment access.
- Event discovery.
- Campus map.
- Notifications.

Use mobile navigation such as:

- Home.
- Explore.
- Wallet.
- Pass.
- Profile.

The most important actions should be reachable within one or two interactions.

### Club workspace

A productivity-oriented interface.

Emphasise:

- Calendar.
- Booking requests.
- Event creation.
- Pending approvals.
- Venue recommendations.
- Team activity.
- Schedule management.

Use a desktop-oriented sidebar with responsive mobile layouts.

### Vendor terminal

A transaction-oriented interface.

Emphasise:

- Large touch targets.
- High-contrast controls.
- Fast QR scanning.
- Clear transaction amounts.
- Unambiguous payment confirmation.
- Minimal interaction requirements.
- Recent orders and sales.

Optimise for use while standing at a busy food stall.

### Admin command centre

A high-information-density operational dashboard.

Emphasise:

- Real-time activity.
- Operational overview.
- Venue capacity.
- Financial reconciliation.
- Pending actions.
- Alert prioritisation.
- Campus map.
- Event timeline.

Use desktop layouts that remain readable on a large screen during the live pitch.

### Security scanner

A simplified mobile interface.

Emphasise:

- Fast scanning.
- Large valid and invalid indicators.
- Check-in or check-out selection.
- Venue identification.
- Capacity awareness.
- Minimal distractions.

### Guest experience

A polished digital concierge portal.

Emphasise:

- Digital pass.
- Itinerary.
- Reporting location.
- Guest logistics.
- Assigned coordinator.

---

## 19. Required pages

Build and connect all necessary pages.

### Public

- Landing page.
- Login.
- Registration.
- Festival schedule preview, where appropriate.
- Invitation acceptance page.

### Attendee

- Home.
- Events.
- Event details.
- Personal itinerary.
- Wallet.
- Mock top-up.
- Payment authorisation.
- Transaction history.
- Digital pass.
- Campus map.
- Notifications.
- Profile.

### Club

- Dashboard.
- Venue calendar.
- Booking request creation.
- Booking details.
- Booking history.
- Event management.
- Guest invitation management.
- Notifications.

### Vendor

- Dashboard.
- POS terminal.
- QR scanner.
- Menu management.
- Payment history.
- Sales analytics.
- Refund requests.
- Stall configuration.

### Administrator

- Command centre.
- Venue management.
- Booking approvals.
- Festival calendar.
- User management.
- Vendor management.
- Wallet and ledger overview.
- Financial reconciliation.
- Guest management.
- Digital pass management.
- Live campus map.
- Incident management.
- Announcements.
- Audit logs.
- Security monitoring.
- FestPulse simulation.
- Settings.

### Security

- Scanner.
- Checkpoint selection.
- Recent scans.
- Venue occupancy.
- Incident reporting.

Consolidate closely related functionality when appropriate. Avoid creating excessive mostly empty pages.

---

## 20. Accessibility and interaction requirements

Meet practical WCAG AA goals.

Include:

- Keyboard navigation.
- Visible focus states.
- Accessible form labels.
- Appropriate contrast.
- Reduced-motion support.
- Screen-reader-friendly status messages.
- Accessible modal focus management.
- Responsive tables.
- Meaningful empty states.
- Useful loading states.
- Actionable error messages.
- Confirmation dialogs for destructive actions.

Use animations selectively to clarify transitions or provide feedback.

Avoid animation that delays high-frequency operational tasks.

Test common viewport sizes, including approximately:

- 390px mobile.
- 768px tablet.
- 1440px desktop.

---

# SYSTEM ARCHITECTURE

## 21. Architecture principles

Implement a modular monolith.

The architecture should be:

React clients → Express API → PostgreSQL.

Use Socket.IO for authorised real-time notifications and events.

Organise backend code into modules with clear responsibilities.

Suggested modules:

- Authentication.
- Users.
- Festivals.
- Clubs.
- Venues.
- Bookings.
- Events.
- Wallets.
- Ledger.
- Vendors.
- Payments.
- Guests.
- Invitations.
- Passes.
- Check-ins.
- Occupancy.
- Notifications.
- Announcements.
- Incidents.
- Audit.
- Analytics.
- Simulation.

Separate:

- Routes.
- Validation schemas.
- Controllers.
- Services.
- Database access.
- Authorisation policies.
- Shared error handling.

Keep business-critical transactional logic in clearly identifiable service functions.

Controllers should remain thin.

Do not place critical financial integrity logic inside frontend components.

---

## 22. Suggested repository structure

```text
festos/
├── apps/
│   ├── web/
│   │   ├── public/
│   │   └── src/
│   │       ├── assets/
│   │       ├── components/
│   │       ├── features/
│   │       ├── layouts/
│   │       ├── pages/
│   │       ├── hooks/
│   │       ├── lib/
│   │       ├── routes/
│   │       └── styles/
│   └── api/
│       └── src/
│           ├── config/
│           ├── database/
│           ├── middleware/
│           ├── modules/
│           ├── security/
│           ├── realtime/
│           ├── utilities/
│           └── tests/
├── packages/
│   └── shared/
├── database/
│   ├── migrations/
│   └── seeds/
├── docs/
├── tests/
│   ├── integration/
│   ├── e2e/
│   └── load/
├── scripts/
├── .github/workflows/
├── .env.example
├── docker-compose.yml
├── README.md
└── package.json
```

Modify this structure if a simpler equivalent better suits the chosen tooling.

Use workspaces where beneficial.

Provide a straightforward root-level development command.

---

## 23. Database design

Design a normalized PostgreSQL schema with appropriate relationships, constraints and indexes.

Suggested tables:

### Identity and festival management

- users
- sessions
- festivals
- festival_memberships
- clubs
- club_members
- role_assignments

### Scheduling

- venues
- venue_resources
- venue_maintenance
- bookings
- booking_decisions
- events
- event_registrations
- event_favourites

### Financial system

- wallets
- ledger_accounts
- ledger_transactions
- ledger_entries
- mock_topups
- vendors
- vendor_items
- orders
- order_items
- payment_requests
- payment_tokens
- refunds
- idempotency_keys

### Guest management

- guests
- invitations
- guest_itineraries
- passes
- checkpoints
- admissions
- check_ins

### Operations

- announcements
- notifications
- incidents
- audit_logs
- simulation_runs

This is a suggested schema, not a requirement to create unnecessary tables.

Use a reasonable design while meeting every business requirement.

### Database conventions

- Appropriate primary keys.
- Foreign keys.
- Unique constraints.
- Check constraints.
- Appropriate indexes.
- Timezone-aware timestamps.
- UTC storage with local timezone display.
- Integer minor units for financial values.
- Explicit status constraints.
- Database migrations.
- Deterministic seed data.
- Ownership and festival-scope validation.

Where a multi-festival model is implemented, prevent cross-festival resource access.

Implement indexes for common queries such as:

- Venue and time ranges.
- Booking status.
- Festival event times.
- Wallet transaction history.
- Payment token lookup.
- Vendor transaction history.
- Pass lookup.
- Active admissions.
- Notification retrieval.
- Audit timestamps.

Document why the indexes exist.

Provide an entity-relationship diagram in Mermaid or another readable format.

---

## 24. API design

Use consistent REST APIs under `/api/v1`.

Suggested endpoints:

### Authentication

```text
POST /auth/register
POST /auth/login
POST /auth/logout
GET  /auth/me
```

### Bookings

```text
GET  /venues
GET  /venues/:id/availability
GET  /bookings
POST /bookings
GET  /bookings/:id
POST /bookings/:id/approve
POST /bookings/:id/reject
POST /bookings/:id/cancel
POST /bookings/recommendations
```

### Wallet and payments

```text
GET  /wallet
GET  /wallet/transactions
POST /wallet/topups
POST /wallet/topups/:id/confirm
POST /vendor/orders
POST /payment-requests
POST /payment-requests/:id/authorise
POST /payments/redeem
GET  /payments/:id
POST /refunds
```

### Guests and passes

```text
GET  /guests
POST /guests
POST /guests/:id/invitations
POST /invitations/:token/accept
POST /invitations/:token/decline
GET  /passes/:id
POST /passes/:id/revoke
POST /check-ins
POST /check-outs
```

### Administration

```text
GET  /admin/overview
GET  /admin/analytics
GET  /admin/audit-logs
GET  /admin/reconciliation
GET  /admin/occupancy
POST /announcements
POST /incidents
```

### Simulation

```text
POST /simulation/start
POST /simulation/:id/pause
POST /simulation/:id/resume
POST /simulation/:id/stop
POST /simulation/:id/reset
GET  /simulation/:id/status
```

Adapt endpoint names to the final implementation.

Requirements:

- Request validation.
- Response consistency.
- Correct HTTP status codes.
- Pagination.
- Filtering.
- Authorisation.
- Resource ownership checks.
- Meaningful errors.
- Idempotency for sensitive operations.
- Request IDs.
- Structured logging.

Generate or maintain OpenAPI documentation for core endpoints if practical.

Do not leak database stack traces or sensitive information to clients.

---

# SECURITY AND RELIABILITY

## 25. Security requirements

Explicitly address:

- SQL injection.
- Cross-site scripting.
- CSRF.
- Broken access control.
- IDOR vulnerabilities.
- Session theft.
- Brute-force login attempts.
- Token replay.
- Forged QR codes.
- Double-spending.
- Duplicate callbacks.
- Negative wallet balances.
- Concurrent booking conflicts.
- Duplicate check-ins.
- Unauthorised socket subscriptions.
- Unauthorised simulation access.
- Sensitive data exposure.

Use parameterised SQL queries or equivalent safe database access.

Validate all untrusted input.

Apply reasonable request body size limits.

Configure relevant security headers.

Keep secrets in environment variables.

Provide `.env.example` without real secrets.

Never commit secret keys or production credentials.

Avoid logging passwords, raw payment tokens, invitation secrets or authentication cookies.

Implement least-privilege principles.

Use server-side authorisation on every protected operation.

Record administrative decisions and sensitive financial actions in audit logs.

An audit log stored in the same database is not inherently tamper-proof. Describe it honestly and restrict modifications through application and database permissions.

---

## 26. Peak-load readiness

The festival may involve thousands of attendees.

Design for bursty workloads.

Implement:

- PostgreSQL connection pooling.
- Proper indexes.
- Paginated results.
- Bounded request sizes.
- Efficient aggregation queries.
- Avoidance of N+1 query patterns.
- Consistent transaction locking.
- Safe retry policies.
- Timeouts.
- Rate limits.
- Graceful shutdown.
- Health check endpoint.
- Readiness check endpoint.

For continuously updated dashboards, avoid recomputing expensive global aggregates on every client interaction.

Use appropriately bounded debouncing, periodic refresh or incremental updates with authoritative database reconciliation.

The baseline deployment can use a single Express instance.

If documenting horizontal scaling, explain the additional coordination needed for sessions, real-time messaging and rate limits.

Do not claim multi-instance scalability unless implemented and tested.

---

## 27. Failure handling

Handle the following cases explicitly:

- PostgreSQL unavailable.
- Temporary network disconnection.
- Lost payment response.
- Duplicate request submission.
- Expired token.
- Expired session.
- Concurrent wallet update.
- Concurrent venue approval.
- Duplicate pass scan.
- Socket reconnection.
- Server restart.
- Simulation failure.

Guarantee that unsuccessful or incomplete financial operations do not appear as confirmed.

Present actionable user-facing messages.

Use database transactions for multi-step operations.

Never silently swallow exceptions.

---

# TESTING AND VALIDATION

## 28. Automated testing

Create unit, integration and end-to-end tests.

Use a dedicated test database.

Do not allow automated tests to delete or modify production data.

### Unit tests

Cover:

- Monetary arithmetic.
- Input validation.
- Venue recommendation scoring.
- Schedule overlap detection.
- Itinerary conflict detection.
- Permission policies.
- Token expiration.
- Queue estimation.

### Integration tests

Cover actual PostgreSQL-backed operations:

- User authentication.
- Role restrictions.
- Resource ownership.
- Booking creation.
- Booking approval.
- Booking rejection.
- Adjacent time slots.
- Overlapping reservations.
- Concurrent booking approvals.
- Wallet top-ups.
- Duplicate top-up retries.
- QR redemption.
- Duplicate token redemption.
- Concurrent spending.
- Insufficient funds.
- Forged or expired token rejection.
- Vendor ownership validation.
- Refunds.
- Ledger reconciliation.
- Guest invitations.
- Valid and invalid passes.
- Duplicate concurrent check-ins.
- Check-out.
- Capacity enforcement.
- Audit logging.

### End-to-end tests

Build automated browser tests for the core judge demonstration.

Flow A:

Club creates a booking → administrator approves → calendar updates.

Flow B:

Attendee tops up wallet → vendor creates order → attendee authorises → vendor redeems token → wallet and sales update.

Flow C:

Administrator invites guest → guest accepts → pass is generated → security checks guest in → dashboard updates.

Flow D:

Two conflicting room approvals are attempted → exactly one succeeds.

Flow E:

A payment token is redeemed concurrently → exactly one charge is recorded.

Flow F:

A payment response is interrupted → original transaction result is recovered safely.

### UI validation

Verify:

- Navigation.
- Forms.
- Loading states.
- Empty states.
- Error states.
- Mobile responsiveness.
- Keyboard access.
- Visual polish.
- No unintended horizontal overflow.
- No browser console errors during normal core flows.

Run the application and inspect actual rendered screens.

Do not consider the UI finished merely because the build succeeds.

---

## 29. Load testing

Create reproducible load-testing scripts.

Test representative workloads such as:

- Concurrent authenticated schedule reads.
- Concurrent booking approvals.
- Concurrent wallet redemptions.
- Dashboard queries.
- Entry scans.
- Mixed festival activity.

Start with manageable workloads and increase concurrency based on the available environment.

Record actual:

- Environment specifications.
- Test duration.
- Concurrent virtual users.
- Request rate.
- Successful requests.
- Error rate.
- Expected business-rule rejections.
- Unexpected failures.
- Median latency.
- p95 latency.
- Throughput.
- Observed bottlenecks.

Distinguish expected HTTP 409 conflict responses from unexpected server errors.

After financial stress tests, run invariant and reconciliation checks.

Do not claim support for 10,000 concurrent users unless a properly documented test demonstrates it.

If the environment cannot support large tests, state the limitation transparently.

Maintain `docs/TEST_RESULTS.md` with real observations.

---

# WINNING DEMO EXPERIENCE

## 30. Seed data

Provide realistic, entirely synthetic festival data.

Example festival:

**AURA — Annual Campus Festival**

Make festival dates and branding configurable.

Seed:

- Multiple festival days.
- 10 or more venues.
- 20 or more events.
- Multiple clubs.
- Multiple vendors.
- A variety of menu items.
- Attendee accounts.
- Administrators.
- Security staff.
- Guests and performers.
- Pending and approved reservations.
- Demo wallets.
- Transaction history.
- Notifications.
- Operational alerts.

Use a smaller default dataset suitable for fast development.

Provide an optional larger seed dataset for realistic dashboard demonstration and performance testing.

All seeded financial history must be internally consistent.

Document which records are generated demonstration data.

Do not pretend seeded data represents actual festival activity.

Allow an administrator to reset an isolated demonstration festival to a known starting state.

---

## 31. Judge demonstration mode

Create a dedicated, access-controlled demo guide or demonstration workspace.

Enable quick navigation between role-specific views.

Provide deep links to the relevant screens.

Prepare these demonstration scenarios:

### Scenario 1 — Smart room booking

- A club submits a booking request.
- Administrator reviews and approves it.
- The calendar updates immediately.
- A second club requests the same time.
- FestOS identifies the conflict.
- It recommends a suitable alternative.

### Scenario 2 — Double-spending protection

- An attendee tops up ₹500 using the mock checkout.
- A vendor prepares a ₹120 order.
- The attendee authorises the exact payment.
- A secure QR is generated.
- Two concurrent redemption requests are submitted.
- Exactly one succeeds.
- The attendee's balance changes from ₹500 to ₹380.
- The vendor receives ₹120 once.
- The ledger remains consistent.
- The duplicate attempt is visibly identified.

### Scenario 3 — Guest and performer management

- Create a guest invitation.
- Accept the invitation.
- Open the generated pass.
- Scan through the security interface.
- Confirm check-in.
- Show the command centre update.

### Scenario 4 — Capacity management

- Activate an isolated crowd simulation.
- Increase auditorium occupancy.
- Trigger a capacity warning.
- Show alternatives to attendees.
- Pause admissions.

### Scenario 5 — Network failure

- Interrupt connectivity.
- Display cached public schedule.
- Attempt a secure payment.
- Demonstrate that it remains unverified or pending.
- Restore connectivity.
- Recover authoritative payment status without double-charging.

### Scenario 6 — Concurrent booking approvals

- Prepare two overlapping pending bookings.
- Submit approval requests simultaneously.
- Show that PostgreSQL permits only one.
- Display both the API outcomes and final booking state.

All demonstrations must exercise genuine application behaviour.

Do not use fabricated security results, fake requests or pre-recorded success screens.

---

## 32. Five-minute pitch

Create a complete pitch script in `docs/PITCH.md`.

Use the following structure.

### 0:00–0:30 — Problem

"Our campus festivals bring together thousands of students, performers, clubs and vendors. Yet the operations behind them still depend on spreadsheets, WhatsApp messages and physical coupons."

Explain the resulting fragmentation and risks.

### 0:30–1:00 — Solution

Introduce FestOS.

"FestOS is not another event listing website. It is a complete operating system for running a campus festival."

Briefly show the role-specific experiences.

### 1:00–1:45 — Room booking

Demonstrate a genuine request and approval.

Explain database-level overlapping reservation protection and smart venue alternatives.

### 1:45–2:30 — Financial security

Demonstrate the QR wallet payment flow.

Execute a concurrent duplicate redemption attempt.

Show the correct balance and vendor proceeds.

Explain why the payment succeeds only once.

### 2:30–3:00 — Guest management

Show invitation acceptance, digital passes and secure venue check-in.

### 3:00–3:45 — Live operations

Show the command centre reacting to confirmed operations.

Display venue capacity and operational activity.

### 3:45–4:30 — Innovation

Show FestPulse and network-resilient festival mode.

Explain how the system supports real festival conditions.

### 4:30–5:00 — Technical credibility and impact

Show:

- Actual concurrency test outcomes.
- Actual load-test observations if available.
- Database architecture.
- Security controls.
- Reproducible deployment.
- Future adoption potential.

End with:

"From the first venue reservation to the final financial reconciliation, FestOS brings the entire festival into one secure, connected operating system."

Create a backup demonstration plan in case connectivity, camera access or deployment fails during judging.

---

# DOCUMENTATION AND DELIVERABLES

## 33. README

Create an exceptional README containing:

- Project name.
- Tagline.
- Problem statement.
- Solution overview.
- Feature summary.
- Role descriptions.
- Architecture overview.
- Screenshots captured from the actual application.
- Technology stack.
- Setup instructions.
- Environment variables.
- Database migration commands.
- Seed commands.
- Demo credentials.
- Test commands.
- Load-testing commands.
- Deployment instructions.
- Security overview.
- Known limitations.
- Future improvements.
- AI usage disclosure.
- Relevant AI conversation share links supplied by the team.
- License information appropriate to the repository.

The README must allow a judge to run the project without guessing missing setup steps.

---

## 34. Architecture document

Create `docs/ARCHITECTURE.md`.

Include:

- System context diagram.
- Component architecture diagram.
- Database entity-relationship diagram.
- Authentication flow.
- Booking approval sequence.
- Wallet redemption sequence.
- Guest check-in sequence.
- Real-time event delivery.
- PWA and network recovery architecture.
- Deployment topology.
- Technology decisions and reasons.
- Design trade-offs.
- Scaling considerations.
- Known limitations.

Use Mermaid diagrams where appropriate.

Explain why PostgreSQL is a strong fit for the required consistency and concurrency guarantees.

---

## 35. Database documentation

Create `docs/DATABASE_SCHEMA.md`.

Include:

- Important tables.
- Relationships.
- Constraints.
- Status lifecycles.
- Indexes.
- Financial invariants.
- Booking overlap constraints.
- Admission invariants.
- Migration strategy.
- Seed data approach.

Explain the accounting model clearly enough that a technical judge can independently verify it.

---

## 36. Security and failure note

Create `docs/SECURITY_AND_FAILURE.md`.

The principal submission document should be approximately one page, with links to detailed technical documentation where necessary.

Address:

1. Authentication and RBAC.
2. SQL injection prevention.
3. QR token authenticity.
4. QR replay prevention.
5. Atomic wallet redemption.
6. Idempotent financial operations.
7. Database-level booking conflict protection.
8. Duplicate check-in prevention.
9. Crowd-peak load considerations.
10. Offline failure behaviour.
11. Recovery after network interruptions.
12. Known limitations.

Include concise threat scenarios and the corresponding mitigations.

Never describe the application as completely unhackable or fraud-proof.

Describe what is prevented, what is mitigated and what remains outside the prototype's verified security guarantees.

---

## 37. AI usage disclosure

The hackathon organisers explicitly require AI workflows and prompts to be documented.

This is mandatory.

Create:

```text
docs/AI_USAGE.md
docs/PROMPT_LOG.md
docs/AI_WORKFLOW.md
```

Maintain these documents from the beginning of development.

Record:

- AI tool name.
- Model information when available.
- Exact initial master prompt.
- Subsequent substantive prompts.
- Tasks performed by AI.
- Proposed architectural decisions.
- Decisions accepted or changed by the human team.
- Files or modules significantly generated by AI.
- Verification methods.
- Tests performed.
- Known limitations.
- Relevant conversation share links.

Record the high-level implementation workflow and observable engineering actions. Do not invent or attempt to reveal hidden private reasoning.

Do not fabricate missing prompts or conversation URLs.

If share links are unavailable, leave clearly marked placeholders for the human team to fill before submission.

Include an AI disclosure section in the root README linking to all AI documentation.

Explicitly state which components were generated, reviewed and tested with AI assistance.

---

## 38. Additional documentation

Create:

```text
docs/
├── ARCHITECTURE.md
├── DATABASE_SCHEMA.md
├── SECURITY_AND_FAILURE.md
├── AI_USAGE.md
├── PROMPT_LOG.md
├── AI_WORKFLOW.md
├── TEST_RESULTS.md
├── DEMO_GUIDE.md
├── PITCH.md
├── DEPLOYMENT.md
├── API.md
└── KNOWN_LIMITATIONS.md
```

Avoid redundant filler.

Each document should serve a clear submission or engineering purpose.

---

# DEPLOYMENT

## 39. Local deployment

Provide a Docker Compose configuration for the necessary services.

At minimum:

- PostgreSQL.
- Express backend.
- React frontend, or a unified application build served appropriately.

Support both Docker-based and normal local development where practical.

Provide commands equivalent to:

```bash
npm install
npm run db:migrate
npm run db:seed
npm run dev
```

And:

```bash
docker compose up --build
```

Use health checks and sensible startup ordering.

Ensure a clean database can be initialised through documented commands.

Provide environment variable templates.

Make deployment configuration compatible with real camera access through HTTPS.

---

## 40. Production-inspired deployment

Provide deployment documentation for a practical hosting architecture.

Use managed PostgreSQL if available and a Node.js-compatible application host.

The hosted frontend and backend must be configured consistently for authentication, CORS, HTTPS and sockets.

Avoid introducing services that violate the PERN stack requirement.

Implement a deployment path that does not require paid services to run locally.

Do not assume access to external hosting credentials, payment accounts or domain configuration.

If live hosting cannot be completed without credentials, prepare deployment-ready configuration and document the exact remaining steps.

---

# IMPLEMENTATION ROADMAP

## 41. Development priorities

### P0 — Must be fully working

These features are compulsory:

- Authentication.
- At least four roles.
- Backend RBAC.
- Venue calendar.
- Booking request workflow.
- Approve and reject workflow.
- Database-level conflict prevention.
- Wallet top-up.
- Secure QR redemption.
- Transaction history.
- Atomic double-spend protection.
- Guest registration.
- Invitations.
- Digital passes.
- Venue check-in.
- Guest logistics.
- Live admin dashboard.
- Core tests.
- Seed data.
- Setup instructions.
- Architecture documentation.
- Security note.
- AI documentation.

### P1 — Major differentiators

Implement after P0 is stable:

- Live campus map.
- Occupancy management.
- Smart venue recommendations.
- FestPulse simulation.
- Actual concurrent attack-resistance demonstrations.
- Network recovery.
- Offline public information.
- Personalised event itinerary.
- Incident management.
- High-quality responsive interfaces.

### P2 — Optional polish

Implement if time permits:

- Downloadable passes.
- Advanced reporting.
- Vendor settlement exports.
- Push notifications.
- Additional visualisation.
- Multi-festival administration.
- Advanced recommendation preferences.

Never sacrifice P0 completeness for P2 polish.

---

## 42. Execution phases

### Phase 1: Foundation

- Repository structure.
- Tooling.
- Design system.
- PostgreSQL migrations.
- Authentication.
- RBAC.
- Demo accounts.
- Initial documentation.

Exit condition: all role accounts can authenticate, and protected APIs reject unauthorised access.

### Phase 2: Booking

- Venue management.
- Calendar.
- Requests.
- Approval.
- Rejection.
- Conflict constraints.
- Concurrency tests.

Exit condition: simultaneous conflicting approvals cannot both succeed.

### Phase 3: Wallet and vendor

- Financial schema.
- Mock top-ups.
- Ledger.
- Vendor POS.
- Payment authorisation.
- QR token generation.
- Redemption.
- Refunds.
- Security tests.

Exit condition: concurrent duplicate redemptions cannot debit more than once, and reconciliation succeeds.

### Phase 4: Guest management

- Invitations.
- Guest portal.
- Digital passes.
- Scanner.
- Check-ins and check-outs.
- Logistics.

Exit condition: a complete guest invitation-to-check-in workflow is functional.

### Phase 5: Live operations

- Dashboard.
- Real-time updates.
- Capacity tracking.
- Campus map.
- Announcements.
- Incidents.

Exit condition: actions from different authenticated sessions update relevant dashboard data.

### Phase 6: Innovation

- Smart venue recommendations.
- Fest Navigator.
- FestPulse.
- Offline public information.
- Safe network recovery.

Exit condition: the differentiators provide genuine functionality, not merely mock visuals.

### Phase 7: Polish

- Complete UX refinement.
- Responsive design.
- Accessibility.
- Actual screenshots.
- End-to-end tests.
- Security review.
- Performance tests.

Exit condition: the complete judge demonstration can be executed without broken flows.

### Phase 8: Submission

- Architecture documentation.
- Security and failure note.
- Test report.
- Final README.
- AI prompt and workflow disclosure.
- Deployment guide.
- Five-minute pitch.
- Demo recovery plan.

---

## 43. Definition of done

The project is complete only when the following conditions are verified:

- A new developer can clone and run it using documented commands.
- At least four roles authenticate successfully.
- Backend permissions prevent cross-role and unauthorised resource access.
- A club can request a room reservation.
- An admin can approve or reject it.
- Conflicting approved reservations cannot exist.
- A real PostgreSQL concurrency test verifies booking protection.
- An attendee can top up a simulated wallet.
- A vendor can create an order.
- An attendee can authorise the payment.
- A valid QR token can be redeemed.
- Replaying the token cannot charge the wallet again.
- Concurrent spending cannot create a negative balance.
- Financial ledger records reconcile.
- Guest invitations work.
- Digital passes can be verified.
- Duplicate entry scans do not create duplicate admissions.
- Venue capacity remains consistent.
- Relevant dashboard metrics update after committed transactions.
- Mobile layouts are usable.
- Desktop layouts look polished.
- Core actions have meaningful feedback.
- Important failure states are handled.
- Actual automated tests have been run.
- Test outcomes are documented honestly.
- Architecture and security documentation exist.
- AI usage documentation is complete except for explicitly identified human-supplied details.
- The entire core demonstration can be completed within five minutes.

---

## 44. Final engineering review

Before declaring completion, perform a rigorous self-review.

Inspect:

- Security vulnerabilities.
- Race conditions.
- Incorrect accounting.
- Broken booking constraints.
- Missing authorisation checks.
- Resource ownership.
- Invalid state transitions.
- Duplicate operations.
- Unprotected endpoints.
- Socket authorisation.
- Concurrent admission updates.
- Error handling.
- Cache consistency.
- Performance bottlenecks.
- Accessibility.
- Responsive layouts.
- Dependency issues.
- Missing documentation.
- Setup reproducibility.
- Test database isolation.

Fix critical issues before adding optional features.

Generate a final report containing:

1. Implemented features.
2. Incomplete features.
3. Test commands.
4. Actual test results.
5. Known bugs.
6. Known limitations.
7. Security considerations.
8. Local startup instructions.
9. Deployment instructions.
10. Demo accounts.
11. Recommended pitch sequence.
12. Remaining human actions.

Do not hide unfinished work.

---

## 45. Final instruction

Begin implementation now.

First establish the project plan, architecture and database foundation, then proceed through the phases.

Do not stop after scaffolding.

Do not wait for approval for routine implementation decisions.

Use sensible defaults wherever requirements permit.

Ask for clarification only when a genuinely consequential decision cannot be made safely or necessary external credentials or permissions are missing.

Prioritise correctness, real functionality, visual excellence and demonstrable technical robustness.

We are building FestOS to win a competitive hackathon.

Every important engineering decision should contribute to at least one judging criterion.

The result should feel like a startup-quality product that a university festival committee could genuinely pilot, while remaining honest about prototype limitations.
`````

## Prompt 2 (2026-12-24 08:26 UTC): commit practice

> also when you commit i dont want claude in contributors, also commit frequently, it hsoulnt look like you commited everything at once, it should be systematic with good commit messages etc

## Prompt 3 (2026-12-24): campus map

Sent with a Google Maps screenshot of the BITS Pilani Hyderabad campus, which is not included here.

> this is my college layout and during fests normally the coupon stalls are near mess1 and in acad block which is near auditorium, so if you can make the map according to that

## Prompt 4 (2026-12-24): map corrections

> open air concert is the amphitheatre in the image , the north gate is near the hindu temple, lecture hall 101 is basically G101, and there is seminar hall above the auditorium

## Prompt 5 (2026-12-24): rooms, capacities and first aid

> upstairs of auditorium, tutorial can be anythingbetween g101-107,201-207, or f102-105,201-207. auditorium is around 1000, amphitheatre is around 100, all other tut rooms be around 60 and rooms like f102,103,104,105 are lecture halls so around 300, the first aid points are anywhere in ends of library halls which is between library and A block that grass area.

## Prompt 6 (2026-12-24): main stage and capacities

> yes amphitheatre is small, it can accomodate only about 150-200 at max, the auditorium is 1000 or around 1200 ig, but library lawns is where everything happens so around 1200 there.

## Prompt 7 (2026-12-24): Gaming Arena and classrooms

> gamin arena is mostly arranged in F block, yes you can add the G and F rooms only for bookings not in map

## Prompt 8 (2026-12-24): finding things on the map

> how do i check where you have kept all those?

## Prompt 9 (2026-12-24): entry points, access and the Fest tab

> you can remove the nort/east gate. there is only one main gate.also there is no seperate entry point for all these places, the entry points should only be there for like for people coming to fest- they will be getting qr with the places they have been given access to, for ex they can enter thrugh main gate, they have access to auditorium, to lib lawns where the main stage performance will be going. like that i want it to be. also the the check points should only be for main gate, auditorrium, lib laws, artist backstage pass, pit entry. make this for a seperate fest tab. like if a fest is being organised everyone can be tracked there

## Prompt 10 (2026-12-24): name changes and the brief as a checklist

Sent with the text of the hackathon brief (mandatory baseline, deliverables, judging criteria and ground rules), which is not repeated here.

> i have changed few names rest this is the checklist

## Prompt 11 (2026-12-24): BST

> also add BST on top for every access guy. BST referes to bitsian standard time - you dont need to add thsi fullform, its basically how delayed the concerts are going. normally president or club organisers can add this bst.

## Prompt 12 (2026-12-24): SU roles and single entry

> add a SU president role,SU Gen Sec Role, SU Cult Sec Role and there is no club organisers, they are club Presidents. and yep this is super good, also the QR every person has will be having access to places, there is no need to generate Qrs again and again, also the Qr will be working only once to places like Main Stage, Auditorium to avoid people to go multiple entries

## Prompt 13 (2026-12-24): scan and pay

> so these attendees will be having money topped up in their account right, when they want to pay for a food vendor, they need to just scan the qr of the food stall, the money gets instantly deducted from the attendee to vendor in a split second also the details of the order shows up on vendor screen.
