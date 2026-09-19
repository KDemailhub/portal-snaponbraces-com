# Whole-application readiness review — what is here, what is missing, what I advise

I checked the live database, the automated guards, and the module reports. The build is healthy and
every consistency check passes. The gaps are almost all **"switched off / not filled in yet"**, not
broken code — but two of them mean the app is silently doing nothing where you expect it to act.

## Verified healthy

- All 9 automated guards pass: page-access grid matches the page list (43 pages), every alert link
  resolves (118 routes), every email-enabled alert has a branded template (79), no database-column
  drift across 5,020 field references, search pickers converted, offline cache and project surfaces OK.
- 97 alert templates seeded, 134 permissions × 456 role grants seeded, write-access hardening on
  tasks/clinical notes/findings/procedures/production jobs in place, hand-over (delegation) working
  end to end, 676 catalogue entries loaded (255 findings, 323 procedures, 22 services, 76 case types),
  6 consent templates.

## Gap 1 — Nothing automatic ever runs (highest impact)

There are **zero scheduled background jobs** in this workspace, and **zero delivery rules**
(the table that says "when X happens, tell these people / do this thing" is empty).

In plain terms, today: approving a treatment plan does **not** create the production job;
overdue invoices raise no alert; capacity overload, stock warnings, appointment reminders and
event-driven emails never fire. The events are recorded correctly — nobody is listening.

Fix: seed the delivery rules for the events that already emit, then schedule the two protected
background routes (event dispatcher every ~30s, agent pulse hourly). Then prove it by approving a
plan and watching the job appear.

## Gap 2 — Email cannot leave this workspace

The app is set to send from **info@secure.snaponbraces.com** and to build every shareable link on
**secure.snaponbraces.com**. That sender domain is not yet set up **in this project's workspace**.
Until it is: app emails do not send, and sign-in emails come from a generic sender. Everything else
(in-app alerts, links, reply pages) works. You said you would do this last — noted, nothing to change
in code.

## Gap 3 — The workspace itself is empty of people and places

Live counts: **0 organisations, 0 clinic/doctor/lab records, 0 Circles, 0 project assignments,
1 login (you)**. So nobody except you can see anything, because there is nothing to see and no one to
see it. This is expected for a fresh rebuild, but it is the real blocker to "the app fulfils the vision".

Advice: do this as one guided pass using the existing step-by-step walkthrough — organisation first,
then records (clinics, doctors, labs, vendors), then logins with a role, then assignments/Circles.
I will drive it with you and verify each person's visible-project count after each step.

## Gap 4 — Catalogue and settings are half-filled

| Area | Now | Consequence |
| --- | --- | --- |
| Fee schedules / price lines | 0 | Nothing is priced; estimates and invoices start from blank amounts |
| Inventory items | 4 | Real list of 59 + consumption recipes still waiting on your review of the proposed sheet |
| Consumption recipes (BOM) | 0 | Stock does not deduct when work completes |
| Dictionary (lexicon) | 0 of 283 | Voice notes and transcripts miss dental vocabulary |
| Shop products | 0 | Shop and orders have nothing to show |
| Tools library | 0 | Tools section empty |
| Plan preset sections | 0 | Plan templates start blank |
| Branding, app settings, document counters, booking settings, feature flags | 0 rows each | Logo/brand, invoice numbering start point, booking windows and module switches all on code defaults |

None of this is a defect; it is data entry. My advice is to import the machine-fillable parts
(fees, inventory + recipes, dictionary, products) from spreadsheets and set the singletons through
the settings screens once, with me checking each afterwards.

## Gap 5 — Two money-path defects reported earlier, to re-verify here

From the earlier module-health pass (original workspace — must be re-checked against this database):

1. **Vendor order cost cannot be cleared** — a trigger writes to a column that does not exist on
   expenses, so zeroing a vendor order cost fails outright.
2. **Foreign-currency spend is booked 1:1** — the exchange rate was stored as 1.000000 even when the
   expense currency differed from the base currency, so the financial ledger overstates or understates
   that spend.

Both are money-correctness issues. I will re-run them here and fix whichever still applies, each with
a before/after proof.

## Gap 6 — The one class of bug no guard catches

Three separate crashes have come from the same shape: two places writing the *same* field in
*different* formats, and one reader understanding only one of them (message attachments took a whole
thread view down this way). Every guard inspects one file at a time, so this is invisible to all of them.

Advice: add a tenth guard that, for each shared payload field, asserts every writer produces a shape
the declared reader accepts. Cheap to build, and it closes a class of blank-screen faults rather than
one instance.

## Gap 7 — Areas never exercised on real data

Dispatch shipments, production batches, vendor orders and aligner lots have never run on data in this
workspace. They render, but their main actions are unproven here. Advice: one throwaway rehearsal
project walked end to end (case → plan → production → dispatch → invoice → receipt), then removed,
with counts shown before and after.

## Housekeeping (no effect today)

235 list reads without a size cap and 76 reads that include archived rows remain at the agreed
baseline, plus 527 database-linter notices that are by-design security helpers. Safe to leave; can be
whittled down whenever you want.

## Suggested order (one step per turn, verified as we go)

1. Delivery rules + background schedule (Gap 1) — makes the app act on its own.
2. Re-verify and fix the two money defects (Gap 5).
3. Guided workspace setup with you: organisation → records → logins → access (Gap 3).
4. Imports: fees, inventory + recipes, dictionary, products; settings singletons (Gap 4).
5. Rehearsal project end to end, then removed (Gap 7).
6. Multi-writer payload guard (Gap 6).
7. Email domain, whenever you are ready (Gap 2).

### Choices I need from you

- **Gap 1 scope:** seed delivery rules for *every* event that already emits (broader, more noise at
  first) or only the ones with a clear recipient today — plans, invoices, appointments, stock?
- **Gap 4 pricing:** should I generate a proposed price list from the 323 procedures and 22 services
  for you to edit, or will you supply the fee sheet?
- **Gap 3 pace:** one organisation and a couple of people first as a pilot, or the full people list in
  one sitting?

## Technical notes

- No rows in `cron.job`; `event_reactions` empty. Dispatcher is `src/lib/event-dispatcher.server.ts`
  behind `/api/public/tasks/event-dispatcher` with `CRON_TASK_KEY`; agent pulse likewise. Scheduling
  goes in a migration using `cron.schedule` + `net.http_post` with the stable project URL.
- Empty singleton tables: `branding_settings`, `app_settings`, `document_counters`,
  `booking_link_settings`, `provider_booking_settings`, `app_feature_flags`, `org_modules`,
  `notification_event_aliases`.
- Gap 5 targets `tg_vendor_order_autoexpense` (`expenses.updated_at`) and `expenses.fx_rate`
  population on non-base-currency rows.
- Gap 6 guard: extend the lint script set with a writer/reader shape check over
  `communications.attachments`, `communications.related_type/related_id`, `case_requests.attachments`,
  `assets.tags`, `domain_events.payload`.
