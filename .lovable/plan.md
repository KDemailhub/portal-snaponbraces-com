# Visit Workspace: adopting the best of the Remedico flow

## What the recording actually shows

A single **appointment-centric visit workspace**. From the week calendar the doctor opens one appointment and never leaves that screen:

```text
Calendar → open appointment → [Appointment overview | Examination | Treat | Perio Chart | Mark | Observe | Archive | Files]
                                                   ↓
   diagnosis picker (ICD codes, grouped) → click tooth → Treat/Mark
                                                   ↓
   Treat tab = reverse-chronological encounter stream (#818 today, #742 Jun, #592 May)
     each encounter: diagnosis line + procedures (done/sent + price) + one free-text note + comments
                                                   ↓
   "Add procedure" → priced catalogue modal (search + category rail + packages)
                                                   ↓
   header counter "2 Create invoice" → New invoice modal (per-line price/discount/qty, invoice discount, total)
                                                   ↓
   Finish → "Appointment done" → New appointment / Add reminder / Skip
   right rail throughout: Treatment plan, Consent forms, Send to patient (summary email)
```

## How our app compares

What we already match or beat: tooth charting, findings, treatment plan options, consent catalogue with OTP, procedure execution with stopwatch/voice, aligner + production + dispatch chain, share links/QR, estimates → invoices, notifications and RBAC. Remedico has none of that depth.

Where their flow is genuinely better, and it is all one thing — **there is no visit as a unit of work in our app**:

1. No `/appointments/:id` route. Our calendar's appointment dialog can jump to the patient, but clinical work then happens at patient scope (`/clinical-notes/:id`, `/procedures/:id`) and billing at `/billing/new`. Three destinations, three contexts, back-button navigation between them.
2. `procedure_records` already carries `appointment_id` and `visit_id`, and `clinical_notes` carries `appointment_id` — the data model supports visits, the UI does not use it. Invoices have no appointment link at all, so "what did this visit bill?" is unanswerable.
3. No encounter stream. Their Treat tab reads as a chronological chart per patient; ours splits findings, procedures and ledger notes into separate panels.
4. No "create invoice from this visit" — pending unbilled procedures are not counted in a header badge, and the invoice is not prefilled from the visit's completed procedures.
5. No visit close-out ritual: mark done → book next appointment / set reminder / email the visit summary.
6. Diagnosis entry: we have findings, but not their code-first grouped picker (Caries / Pulpitis / Gingivitis / Impacted / Abscess / Orthodontic). We hold clinical codes in the catalogue already but do not surface them as a chartable diagnosis rail.

## Proposed build

### 1. Visit Workspace route (core of the change)
`/visit/:appointmentId` — one screen, header = patient chip (name, age, gender, owner chips) + status pill + `Create invoice (n)` + `Finish`. Tabs, each reusing existing components, nothing rewritten:

| Tab | Reuses |
|---|---|
| Overview | appointment details, reason, right rail (treatment plan, consent forms, send-to-patient) |
| Chart | `ClinicalToothChart` + a grouped diagnosis rail driven by the clinical code catalogue |
| Treat | new encounter stream built on `procedure_records` (scoped by `appointment_id`) + `ProcedureExecutionInline` + note/comment row |
| Findings | `ClinicalFindingsPanel` |
| Files | patient assets filtered to this visit |

Calendar and kanban cards get "Open visit" as the primary action; patient-scope pages stay as the longitudinal view.

### 2. Visit → billing link
Add `appointment_id` to `invoices` (nullable, indexed). Header badge counts completed-but-unbilled procedures for the visit; clicking opens the invoice editor prefilled with those lines (price, qty, per-line discount, invoice discount) via the existing `invoice-lines` normaliser. Resulting invoice shows a navigable visit chip; the visit shows the invoice chip.

### 3. Close-out flow
`Finish` → confirm dialog → mark appointment done, fire the existing `appointment.completed` notification, then offer: book next appointment (prefilled patient/doctor), set a reminder task, or email the visit summary (existing transactional email).

### 4. Encounter stream on the patient page
Patient detail gets a "Visits" timeline: one card per past appointment with its diagnoses, procedures, note and invoice chip — the longitudinal read of the same data, replacing the need to hop between panels.

## Other modules — smaller observations

- **Layout**: their sidebar is 10 flat items; ours is far larger. Worth a role-aware collapse (primary items visible, admin/ops nested) rather than more routes.
- **Right-rail pattern**: their persistent context rail (plan / consent / send-to-patient) is a good pattern to repeat on production job and invoice pages, where related actions are currently buried in tabs.
- **Inline priced catalogue picker**: our procedure picker should always show price and package grouping like theirs, so chair-side selection doubles as quoting.
- **Currency/locale**: their prices carry the currency on every line; we standardised on `formatMoney` — worth auditing the new visit surfaces to the same rule.

## Technical notes

- One migration: `invoices.appointment_id` + index + no policy change (existing invoice RLS covers it).
- No new billing or clinical logic — the visit workspace composes existing components and services; `procedure_records.appointment_id` is already populated where set, and a backfill from `visit_id` is included for older rows.
- Routes, notification links and relational chips updated together so `/visit/:id` is a first-class navigation target (chips, inbox, notifications, kanban).

## Suggested sequencing

1. Visit Workspace route + tabs + calendar entry points.
2. Visit → invoice link and header badge.
3. Close-out dialog + next-appointment/reminder/summary email.
4. Patient-page visits timeline, then the layout/right-rail polish.

Tell me if you want all four in one pass or just step 1 first.