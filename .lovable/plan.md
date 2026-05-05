
# Plan — Fees, Presets, Kanban-rethink, then ship the tail

## Part 1 — Why billing shows ₹0 (root cause)

Where each fee comes from today:
- `TreatmentPlanOptionsPanel.applyPreset` copies `presets.unit_price` → `procedures[i].fee`. If you didn't pick a preset (or the preset's `unit_price` was null), the row's fee stays `0`.
- On "Finalize Plan" the panel inserts `procedure_records.fee = p.fee * p.units` — so a 0-fee row becomes a 0-fee procedure.
- `ProcedureExecutionInline.generateInvoice` then prefills the invoice with `procedure_name : fee : teeth`. Zero in → zero out. Billing isn't pulling from any catalog at that point.

So "fees came from Billing UI" is wrong — Billing is just echoing what the plan stored. The wiring gap is: **plan rows can be saved without a preset link, and procedure execution never re-resolves the fee from the catalog before invoicing.**

Fix:
1. `TreatmentPlanOptionsPanel`: store `preset_id` on each row (new column on `procedure_records.preset_id` if missing). Show inline warning when fee is 0 and no preset selected.
2. `ProcedureExecutionInline.generateInvoice`: re-resolve missing fees from `presets` (by `preset_id`, then by `procedure_code`) before navigating, and pass `presetId` in the prefill triple `name:fee:teeth:presetId`.
3. `Billing` prefill parser: when fee is 0 and a `presetId` is present, fetch `presets.unit_price` and `tax_rate` to fill rate + GST. Show a "fee resolved from catalog" badge.
4. Add a one-time migration to backfill `preset_id` on existing `procedure_records` by best-match on `procedure_code`/`procedure_name`.

## Part 2 — Presets: per-tab live search, edit, save

Currently each tab renders the full filtered list with no search; long catalogs (CDT, ICD-10) are unusable.

- Add a sticky search Input at the top of every tab (`q` state per `activeTab`, debounced 150ms).
- Match across `name`, `code`, `description`, `subcategory` case-insensitively.
- Each row gets inline edit (pencil → fields swap to inputs → Save / Cancel). Updates write through `presets` table with optimistic UI and toast.
- Persist `activeTab` and `q` per tab in `localStorage` so reopening the page restores context.
- Verify `applies_to`, `unit_price`, `tax_rate`, `applicable_modules`, `mappings` all round-trip on edit (currently `ItemSpecEditor` covers this, but the row-level edit path drops them — fix).

## Part 3 — Global Kanban: honest assessment + replacement

Frank opinion: a single board that mixes Plans / Aligners / Findings / Jobs / Invoices / Appointments will always feel wrong, because each lane vocabulary is module-specific (a "draft plan" and a "scheduled appointment" don't belong on the same flow). The current `/kanban` page is closer to a tab-switcher between several boards than a real cross-module Kanban — and the `▸` transfer popover, while useful, is the only true cross-module bit.

Recommendation: **keep per-module Kanbans** (Plans / Production / Aligners / Findings — they work), but **replace the `/kanban` landing with a Patient-Centric Ledger** that matches your description:

```text
┌──────────────────────────────┬──────────────────────────────────────────┐
│ Projects (collapsible)       │ Stages of selected entity                │
│  ▸ ✓ Patel R. (3)            │  Findings ▸ Plan ▸ Execution ▸ Invoice  │
│      Clinical    ✓ ✓ ·       │  ●─────────●──────────○─────────○        │
│      Aligners    ✓ ─ ─       │   2 active   1 draft   —        —        │
│      Production  ─ ─ ─        │                                          │
│  ▸   Singh A.    (1)         │  Click any node → opens module Kanban    │
│      Aligners    ✓ ✓ ✓       │  filtered to this patient + lane.        │
└──────────────────────────────┴──────────────────────────────────────────┘
```

Implementation:
- New `PatientLedger.tsx` mounted at `/kanban` (old board moves to `/kanban/board`).
- Left column: virtualized list of patients the user can access. Each row expands to show modules with tick / dash markers driven by counts from `patients`, `clinical_findings`, `treatment_plans`, `procedure_records`, `aligner_treatments`, `production_jobs`, `invoices`, `appointments`.
- Right pane: when a module row is clicked, render the relevant per-module Kanban inline, pre-filtered by `patient_id`. Each card retains its existing `▸` transfer popover.
- Header chips show the patient's "live count" per module; click "Open module" to navigate to the full module page with the same filter applied.
- Realtime: subscribe to per-patient channels so ticks update live as entities move between modules.

This keeps the current modular Kanbans (which actually map to real workflows) and gives you the relational, intermodule visibility you wanted without forcing a fake unified board.

## Part 4 — Finish the tail (in order, after the above lands)

E.2.3 SOAP fold → make `ClinicalNotes` a read-only projection over history+findings+plans+execution; remove duplicate write paths.
E.2.4 Case Pathway interactivity → `StageDetailDrawer` + ancestry hover popups + realtime.
E.2.5 Kanban audit → add Invoices + Appointments boards to `WorkflowKanban`, register full transfer-target map in `kanban-transfer.ts`, verify history drawer on every kind.
F  Global voice (route from FAB → proposal sheet using current section as `target`).
G  Patient Companion + revoke + PIN. ✅
H  Calendar share / public booking. ✅
I  Realtime + RLS audit + viewport QA. ✅
   - Realtime publication covers patients, appointments, journeys, journey_steps, entity_links, phases, treatment_plans, invoices, notifications, production_jobs, signed_consents, patient_portal_actions, case_requests, assets, quick_captures, device_lots, vendor_orders, plus existing clinical_findings/notes/procedure_records/tasks.
   - REPLICA IDENTITY FULL applied to all of the above so UPDATE payloads carry full row state for client diffing.
   - RLS verified ON for every patient-scoped + new portal/booking table; helper `can_access_patient(_user_id,_patient_id)` is the single gate. Public surfaces (PIN gate, public booking) go through SECURITY DEFINER RPCs that revoke direct table access.
   - 110 linter warnings are pre-existing SECURITY DEFINER notices on intentionally public-callable RPCs (share/PIN/booking/consent verify) — these are by design.

## Risk / dedup notes

- `procedure_records.preset_id` may already exist as nullable; verify before adding migration.
- Patient Ledger counts must respect `can_access_patient` RLS — count via existing helper functions, not raw aggregation, to avoid leaks.
- Preset row-level edit must preserve `applies_to`/`mappings` JSON — easy to accidentally null on shallow update.
- Replacement of `/kanban` route: keep deep-link `/kanban/board` redirecting old bookmarks.

## Execution order

1. Part 1 (fee wiring) — small, unblocks billing today.
2. Part 2 (presets search/edit) — same surface, low risk.
3. Part 3 (PatientLedger replacement) — bigger; behind a feature flag for one cycle.
4. Then E.2.3 → E.2.4 → E.2.5 → F → G → H → I as already approved.

Reply **"go"** to proceed in this order, or tell me to reshuffle (e.g. ledger first, fees later).
