# Enhancement pass: Today home, relational rail, saved views, history, offline capture, companion self-service

Six additive enhancements. No schema rewrites, no changes to existing permissions or share-link
behaviour — everything reads through the existing role/permission helpers and the `patient_id` spine.

## 1. Role-aware "Today" strip

A single `TodayStrip` block at the top of the role dashboard, with the row set chosen by role:

- doctor / clinic: today's visits, unsigned clinical notes
- reception / coordinator: unconfirmed appointments, pending change requests
- production / dispatch: jobs due today, overdue stages, lots awaiting handover
- accounts / sales: overdue invoices, receipts not yet applied
- admin: a compact union of the above

Each row is a link into the existing page (never a new flow). Empty states say "nothing due today"
rather than rendering blank cards. Reads only — no writes, no new tables.

## 2. Universal relational rail

One shared `EntityRail` component (built on the existing side-rail drawer look) that lists every
entity linked to a project: plans, phases, jobs, lots, shipments, invoices, estimates, receipts,
consents, appointments. Driven off the existing links/relations already used by the relational chips,
so navigation stays consistent with what is on the list pages today.

Dropped into the project, plan, invoice, estimate, production-job, and shipment detail pages.
Rows the current user cannot access are simply not listed (same access rules as today).

## 3. Saved views + per-role default filters

Registers (billing, estimates, cases, expenses, receipts, production, appointments) get:

- "Save current view" — name it, stored per user in existing settings storage
- a view picker with rename/delete
- a sensible default filter per role applied on first visit only (e.g. accounts lands on unpaid,
  production on active jobs), always overridable and remembered afterwards

No change to the filter logic itself, only persistence and a default starting point.

## 4. Record history tab

A read-only "History" panel (who changed what, when) using the audit/edit-history data that is
already recorded, surfaced on invoice, estimate, plan, production job, and project detail pages.
Reuses the existing history popover formatting. Admin-only fields stay admin-only.

## 5. Offline-tolerant quick capture

Captures and burst photos queue locally (IndexedDB) when the upload fails or the device is offline:

- pending badge with a count, plus per-item retry/discard
- automatic drain on reconnect, in capture order, preserving the label/prefix and series tag
- nothing is lost on a page reload or app restart

Applies to the quick-capture sheet, burst camera, and the companion upload path.

## 6. Companion self-service: consents + balance

Two new companion sections, each independently toggleable per link in the existing
"Companion sections" list in Share settings (alongside plans, messaging, photos, aligner,
appointments, records):

- **Pending consents** — patient sees consents awaiting signature and signs through the existing
  consent flow; nothing new is minted, the same verification path is used
- **Balance** — read-only summary (invoiced, paid, outstanding) with no payment collection

Both default to OFF for existing links, so no currently shared link starts exposing new data.

## Technical notes

- `TodayStrip` and `EntityRail` are new presentational components fed by small query hooks; no
  new RPCs unless an existing one already returns the data.
- Saved views and role defaults live in the existing per-user settings table; keys are namespaced
  per register so they cannot collide.
- The offline queue is a client-side module with a single writer, so a queued upload cannot be
  submitted twice.
- Companion section gating is enforced on the data-returning side as well as in the UI, so a
  toggled-off section returns no data even if the client is tampered with.
- Verification: typecheck, existing test suite, and a headless pass over the touched pages plus a
  companion link with each new section on and off.
