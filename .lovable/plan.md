## What needs to change

You raised five concrete items. Here is what I found and what I will do.

### 1. Move the Patient Ledger under the dental chart (in Workbench tab)

Today the Ledger lives in its own top-level tab. You want it visible on the same screen as the chart so a clinician can do "select tooth → record finding/execution → see it land in the ledger" without tab-switching, and can read what other users wrote earlier today/this visit at a glance.

I will:
- Embed `<PatientNotesLedger>` directly inside `ClinicalWorkflowPanel.tsx`, rendered **below** the dental chart and **below** the Findings/Plans/Execution sub-tabs, on the Workbench tab of `PatientDetail.tsx`.
- Keep the existing top-level "Ledger" tab as a full-width view for cross-visit auditing (no functional duplication — the embedded one defaults to a "today + this user's open work" filter; the full tab keeps the unfiltered 200-row stream).
- Add a new prop `embedded?: boolean` to `PatientNotesLedger` so the embedded variant: collapses by default to ~last 20 entries, removes the page-level header, and exposes a "View full ledger →" link that switches to the existing Ledger tab.

### 2. Reconciliation across users / visits is already wired — verify and complete

The DB triggers already write to `patient_notes` whenever **any user**:
- Creates / status-changes a finding (`tg_finding_to_note`)
- Creates a procedure, transitions its status, or edits its notes (`tg_procedure_to_note`)
- Generates / signs a consent (`tg_consent_to_note`)
- Issues an invoice or receipt (`tg_invoice_to_note`)

So past entries by other users for the same patient are already captured. What was missing in the UI:
- **Author name** — currently the ledger only shows the timestamp. I will join `profiles_public` and render "by {display_name}" on each row so multi-user reconciliation is obvious.
- **Field-level remarks** — execution comments (`procedure_records.notes`), finding remarks (`clinical_findings.remarks`), and plan-option remarks all need to be tagged in the ledger row's `tags` chip strip with a clear label ("Execution comment", "Finding remark", "Plan remark"). The trigger already writes them as the body; I'll add a `field` tag so the chip strip says what the entry is.
- **Filter for "this visit"** — add a date-range filter (Today / Last 7d / All) in the embedded ledger.

### 3. Clarify Plans vs Findings vs Ledger semantics (no behavior change, just confirmation)

Confirming the intended split — what's already true and what I'll polish:
- **Findings tab**: lets you record findings and lists every finding for the patient with status (open / converted-to-plan / resolved). Unchanged. I'll add a small "Converted to plan: {plan name}" inline badge on findings that have a `treatment_plan_options` entry referencing them.
- **Plans tab**: shows all plan options with active/inactive/finalized status; lets you create new ones. Unchanged.
- **Ledger (under chart)**: chronological mixed stream — findings, executions, remarks, comments, plans (status changes), consents, invoices — for the patient, by any user, with author + date stamps. This is the reconciliation surface.

### 4. Consent forms — dropdown is empty because no templates exist

Root cause: `consent_templates` table has **0 rows**. The `<Select>` is wired correctly; there is just nothing to pick.

I will seed a starter set of 6 commonly-used templates (active, with proper placeholders) so the dropdown is usable out-of-the-box, and so admins can edit them under Settings → Consent Templates (page already exists at `/consent-forms`):
1. General Dental Treatment Consent
2. Tooth Extraction Consent
3. Root Canal Treatment Consent
4. Crown / Bridge Consent
5. Orthodontic / Aligner Treatment Consent
6. Implant Surgery Consent

Each will use the supported placeholders: `{{patient_name}}`, `{{patient_age}}`, `{{doctor_name}}`, `{{date}}`, `{{tooth_numbers}}`, `{{procedures}}`, `{{treatment_plan}}`.

Also: I noticed two consent components exist (`ConsentFormEditor.tsx` — used in plans, and `ConsentFormPrint.tsx` — orphaned, not imported anywhere). I'll delete `ConsentFormPrint.tsx` to remove redundancy.

### 5. Verify pending steps from the previous plan

Reviewing the prior plan:
- Backfill `settings_entities` — done.
- Inline Doctor/Clinic/Lab/Company create in `CaseSubmission.tsx` — done.
- Always-open findings panel + ICD-10 keyword chips — done.
- Per-procedure findings picker + multi-finding consent placeholders — partially done (findings link via `linked_finding_ids` exists; the consent multi-select is **not yet wired** — I'll add a finding multi-picker to `ConsentFormEditor` that injects `{{finding_keywords}}` and `{{icd10_codes}}` into the generated HTML).
- Arch/Quadrant chart toggle — **not yet implemented**. I'll add a small mode-switcher above the chart (`Tooth | Quadrant | Arch`) that, when in Quadrant or Arch mode, selects a token (`UR`, `UL`, `LR`, `LL`, `UA`, `LA`) instead of individual teeth and stores it in `scope_kind` + `scope_tokens` on findings/procedures.
- `PatientNotesLedger` UI — done; will be enhanced per items 1 & 2 above.

### Wiring across modules (no redundancy)

After these changes, every clinical write produces exactly one ledger entry through the DB trigger — there is no client-side double-writing. Realtime is already wired (`useRealtimePatient` invalidates queries; `PatientNotesLedger` has its own `postgres_changes` channel scoped to the patient). Billing → ledger and billing → procedures.billing_status flips are also trigger-driven.

## Technical changes

**Database** (one new migration):
- Insert 6 seed `consent_templates` rows (idempotent: `WHERE NOT EXISTS (SELECT 1 FROM consent_templates WHERE name = ...)`).

**Files to edit**:
- `src/components/PatientNotesLedger.tsx` — add `embedded`, `defaultLimit`, `dateFilter` props; join author display name; render author chip; add Today / 7d / All filter; add "View full ledger →" link in embedded mode.
- `src/components/ClinicalWorkflowPanel.tsx` — render `<PatientNotesLedger embedded patientId={patientId} />` below the SubTabs section.
- `src/components/ClinicalFindingsPanel.tsx` — add inline "Converted → {plan name}" badge by joining `treatment_plan_options.linked_finding_ids`.
- `src/components/ConsentFormEditor.tsx` — add multi-finding picker (`finding_ids`) that fills `{{finding_keywords}}` and `{{icd10_codes}}` placeholders.
- `src/components/ToothChartSelector.tsx` *(or inline in `ClinicalWorkflowPanel`)* — add Tooth/Quadrant/Arch mode toggle; emit `scope_kind` + `scope_tokens`.
- `src/pages/PatientDetail.tsx` — keep top-level Ledger tab; no change there. Embedded ledger lives inside Workbench.

**Files to delete**:
- `src/components/ConsentFormPrint.tsx` — orphaned, redundant with `ConsentFormEditor`.

**No schema changes** beyond the seed insert (all tables/columns already exist from the previous migration).
