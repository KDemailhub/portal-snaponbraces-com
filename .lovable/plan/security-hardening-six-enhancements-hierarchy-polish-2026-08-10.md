# Security hardening + six enhancements + hierarchy polish

Ordered so the money and confidentiality fixes land first. Verified against the code before writing:
the estimate resolve handler today performs no expiry and no PIN check, the decide handler compares
the PIN in plaintext with `!==`, and both the invoice-number generator and the inventory decrement are
read-then-write. Those findings are accurate.

## Stage 0 — Share-link and money-path fixes (do first)

**Estimate share link**
- Move the expiry check and the PIN check into the resolve handler. An expired link returns nothing
  instead of the full document.
- PIN-gated links become genuinely confidential: resolve returns only a minimal stub
  (pin required, estimate number, client name) until the correct PIN is supplied; the page asks for the
  PIN first, then requests the document. Approve/decline keeps its own PIN check.
- Store the PIN hashed (the same hashing already used for portal PINs) and compare in constant time.
  Existing plaintext PINs keep working via a one-time compare-then-upgrade on first successful entry,
  so no shared link breaks.
- Add the same token-format validation to the decide handler that resolve already has.

**Numbering and stock races**
- Invoice/proforma numbers move to a database sequence per prefix and year, with a unique constraint on
  the number as a backstop, so two simultaneous approvals cannot collide (GST-relevant).
- Inventory consumption becomes a single atomic decrement in SQL instead of read-modify-write, so
  concurrent approvals can no longer lose stock movements. Low-stock alerts fire off the returned
  post-decrement value.

**Single-session enforcement (currently unreliable)**
Today it is presence-only: it depends on both devices holding a live realtime connection, which is why
it works only sometimes. Proposal: record the claimed session per user in a small table; every session
checks it on load, on window focus, and on realtime change, and any session that is not the claimed one
shows the dialog. "Use this device" writes the new claim, which reliably steps the others down across
networks, reloads and dropped sockets. This needs one small new table — say the word if you would
rather keep it client-only and accept the flakiness.

## Stage 1 — Role-aware "Today" strip
Top-of-dashboard strip, rows chosen by role: doctor/clinic (today's visits, unsigned notes);
reception/coordinator (unconfirmed appointments, pending change requests); production/dispatch (jobs due
today, overdue stages, lots awaiting handover); accounts/sales (overdue invoices, unapplied receipts);
admin sees a compact union. Every row links into an existing page. Read-only, no new tables. Empty
state reads "nothing due today".

## Stage 2 — Universal relational rail
One shared rail listing every entity linked to a project — plans, phases, jobs, lots, shipments,
invoices, estimates, receipts, consents, appointments — reusing the same relations the relational chips
already use. Dropped into project, plan, invoice, estimate, production-job and shipment detail pages.
Entities the viewer cannot access are simply not listed.

## Stage 3 — Saved views + per-role defaults
Billing, estimates, cases, expenses, receipts, production and appointments registers get "Save current
view" (named, per user), a picker with rename/delete, and a sensible first-visit default per role
(accounts to unpaid, production to active jobs), always overridable and then remembered. The filter
logic itself is unchanged.

## Stage 4 — Record history panel
Read-only "History" (who changed what, when) from the audit/edit-history data already recorded, surfaced
on invoice, estimate, plan, production job and project detail pages. Admin-only fields stay admin-only.

## Stage 5 — Offline-tolerant quick capture
Captures and burst photos queue on the device when offline or when an upload fails: pending badge with
count, per-item retry/discard, automatic drain in capture order on reconnect, label prefix and series
tag preserved, survives reload. Covers the quick-capture sheet, burst camera and the companion upload
path.

## Stage 6 — Companion self-service (per-link toggles)
Two new entries in the existing "Companion sections" toggle list, both OFF by default so no live link
starts exposing more:
- **Pending consents** — patient signs through the existing consent flow and verification path.
- **Balance** — read-only invoiced / paid / outstanding. No payment collection.
Gating is enforced where the data is produced, not only in the UI, so a toggled-off section returns
nothing even if the client is tampered with.

## Stage 7 — Compliance framing, retention, disclaimer
- Replace the HIPAA advisory with DPDP Act 2023 wording: named Data Fiduciary, purpose-limited consent,
  breach reporting to the Data Protection Board, and data-principal rights. Where erasure conflicts with
  dental-record retention, the notice states the retention basis rather than promising deletion.
- Retention: a per-record-class retention period in settings plus a "legal hold" flag that blocks
  purge/hard-delete of a project and its children while a dispute is open. Archive/soft-delete behaviour
  is unchanged.
- A short "not clinical decision support — verify before acting" line on knowledge/agent answers.

## Stage 8 — Visual hierarchy polish (subtle)
Panels currently all sit on the same surface, so control groupings read flat. Fix without a redesign:
one step of surface contrast between page background, card and nested control block; section labels in a
smaller uppercase muted style; a hairline separator between control groups instead of an extra box; the
primary action per panel visually distinct with secondaries quiet. Applied first to Share settings, the
billing/estimate editors and Settings, then rolled through the same shared panel components.

## Technical notes
- Resolve gains a two-step contract (stub, then full document after PIN); the page's existing expired and
  PIN branches stay, they just no longer receive data they should not have.
- The numbering sequence and the atomic stock decrement are database changes; PIN hashing reuses the
  existing helper.
- Saved views and role defaults live in the existing per-user settings storage, namespaced per register.
- The capture queue is a single-writer client module, so a queued upload cannot submit twice.
- Verification per stage: typecheck, existing tests, and a headless pass over the touched pages —
  including an expired token, a PIN-protected token with and without the PIN, two concurrent approvals,
  and a companion link with each new section on and off.