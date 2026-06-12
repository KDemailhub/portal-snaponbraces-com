# Clinical Module Flow Overhaul

A focused rework of the patient clinical experience. No RBAC, role, or wiring changes — same permissions, same notifications, same realtime. Only layout, flow, and a few targeted bug fixes.

## 1. New desktop layout (patient clinical hub)

Desktop only (≥1280px). Tablet/mobile keep the current stacked tabs.

```text
┌──────────────────────────────────────────┬──────────────┐
│  Patient header (name, age, ICD chips)   │              │
├──────────────────────────────────────────┤              │
│  Tooth Chart (Palmer)                    │   LEDGER     │
│  — selected tooth highlights below       │   (right     │
├──────────────────────────────────────────┤    rail,     │
│  ▸ Findings   ▸ Plan   ▸ Execution      │    sticky)   │
│  (3 collapsible cards, stacked)          │              │
│                                          │  Balance     │
│  Each card filters by selected tooth     │  Recent inv. │
│                                          │  Recent pay. │
│                                          │  "Pending →" │
└──────────────────────────────────────────┴──────────────┘
```

- A prominent **Start Visit** CTA sits in the patient header — that becomes the default entry path after the user opens the hub (per your choice).
- Right-rail ledger is a read-only summary that links to `/billing` and `/patient-ledger`.

## 2. Visit-first workflow (plan no longer required)

A **Visit** is the new lightweight container. It can stand alone or attach to an existing plan.

```text
Start Visit
  ├─ Purpose (ICD-10 chips, multi-select, optional)
  ├─ Visit note (free text)
  ├─ Procedures (preset picker + qty + fee — pre-filled from preset)
  │     └─ each row: [▶ Execute]  →  marks complete, stamps time
  └─ [→ Send to Invoicing]  (creates DRAFT invoice for reception)
```

- Removing the current "must have a plan" gate in `ProcedureExecution` / `ProcedureExecutionInline`. A visit/procedure can be created directly against the patient.
- If a plan exists, the visit can optionally be linked to it (dropdown, defaults to none).
- Forward arrow on a procedure row = mark executed. Forward arrow on the whole visit = "Send to Invoicing" → reception sees a new row in **Pending Invoices**.
- Orthodontic follow-ups and similar repeat visits no longer need a plan rebuild.

## 3. Execute → Bill → Invoice handoff

Per your choice: forward arrow creates a **DRAFT invoice** routed to reception.

- Each executed procedure carries its fee (from preset, editable inline before send).
- "Send to Invoicing" packages all completed procedures in the visit into one draft invoice with status `draft` + a new flag `awaiting_reception=true`.
- **Place of supply / place of service** becomes optional. Default = the executing user's registered place, else the patient's registered place. Stored automatically; user can override.
- Reception's `/billing` gets a **Pending Invoices** filter chip (draft + `awaiting_reception=true`) at the top.

## 4. Invoice row actions (part payments)

Recommendation, given the app already uses dropdown menus heavily (`DropdownMenu` is the established pattern across `PatientDetail`, `Billing`, kanban, etc.):

**Three-dot kebab menu on every invoice row**, with: View · Edit · **Record Payment** · Print · Delete.

- Record Payment opens a small modal that keeps invoice context visible (amount due shown at top, payment fields below — date, method, amount, reference, note).
- Works identically on desktop and mobile (no slide-over to maintain).
- Same menu appears inside the invoice detail page header for consistency.

Part-payment math (credit logic) already exists — we only add the UX entry point and rendering of payment history.

## 5. Bug fixes (money display)

Two concrete bugs you flagged:

- **Plan editor cost field**: amount input renders an empty box. Root cause: `<Input type="number">` inheriting white-on-white styles from a parent card. Fix: explicit `text-foreground bg-background` tokens + min-width.
- **Procedure fee column** in execution/invoice list: same class issue + a `formatMoney(undefined)` returning empty. Fix: fallback to `0` and apply tokens.

## 6. What stays exactly the same

- RBAC, role permissions, `can_access_patient`, RLS.
- Realtime subscriptions, notifications, audit logs, state-change logging.
- Mobile clinical tabs (unchanged).
- Existing plan/phase/journey share links.
- Production, lab, dispatch modules — untouched.

## Technical notes

- **Layout**: `PatientDetail.tsx` clinical tab gets a `lg:grid lg:grid-cols-[1fr_320px]` wrapper; ledger rail is a new small component `<PatientLedgerRail patientId>` that reuses queries from `PatientLedger.tsx`.
- **Visit container**: reuse `procedure_records` (already has `patient_id`, `status`, fee). Add nullable `visit_id` column + new `visits` table (`id, patient_id, provider_id, icd10_codes jsonb, note, status, created_at`). Migration includes GRANTs + RLS via `can_access_patient`.
- **Gate removal**: drop the "requires plan" check in `ProcedureExecution.tsx` and `ProcedureExecutionInline.tsx`. `plan_id` becomes optional on the form.
- **Invoice handoff**: add `awaiting_reception boolean default false` to `invoices`. New service `createDraftInvoiceFromVisit(visitId)` in `src/services/billing.ts`. Reception filter chip in `BillingList.tsx`.
- **Place of supply**: remove `required` from the form field; resolver helper picks executor's place → patient's place → null.
- **Kebab menu**: extend the existing dropdown used in `BillingList.tsx` rows with a `Record Payment` item that opens the existing payment dialog (already implemented for receipts).
- **Money fields**: audit `<Input type="number">` inside cards in `PlanEditor.tsx` and `ProcedureExecution*.tsx`; ensure `formatMoney` has a `?? 0` guard.

## Out of scope (call out if you want them later)

- Reordering tabs or renaming "Project" terminology.
- New analytics on visit throughput.
- AI summarisation of visit notes.
- Any change to the lab / production / aligner spine.
