
# Fix Plan — Tiered

I'll deliver this in three waves. Each wave is committed independently so you can test between them.

---

## WAVE 1 — Broken flows (P1)

### 1.1 Plan preset section-name sync
- Root cause is stale caches + `plan_sections.data_json._builder.section_title` snapshots overriding live preset titles.
- Fix `PlanContentTabs.buildPresetOverlay` and `resolveSection` so the **current preset section title always wins** over snapshot, and clear `plan-preset-resolver` cache on preset save.
- Add a realtime invalidation: when `presets` row updates, refetch overlays for open plans.

### 1.2 PDF attach broken in plan preset builder
- Investigate `PresetForms.tsx` / element type `pdf_doc` upload path. Currently uploads land but return no `storage_path` on the element because of the recent bare-path change in `services/assets.ts`.
- Fix: normalize upload response to `{ asset_id, storage_path, url }` and store `asset_id` on the element config.

### 1.3 Images not adding / not visible in preset builder
- Same asset-service regression. `image` / `gallery` element uploads write `file_url = octet-stream` and skip `asset_links` for previews.
- Fix media picker to force correct `file_type` from MIME and register `asset_links` row so preview thumbnails resolve.

### 1.4 "Save as template" from plan editor produces weird name/format
- In `PlanEditor` the save-as-template flow reads the auto-generated `plan_name + timestamp` and writes a raw section blob.
- Fix: prompt user for name (already prompts) → **use the entered name verbatim** as `presets.name`, set `category='plan_preset'`, and serialize sections through the same `normalizeFields` builder format used elsewhere so it opens cleanly in preset editor.

### 1.5 Table paste / Excel import broken in preset builder (application mode)
- `TableSectionEditor` works in isolation; in application (patient plan) mode the wrapping form intercepts clipboard events.
- Fix: stop propagation on paste inside `TableSectionEditor` and expose `handlePaste` via the toolbar even when parent form is `onKeyDown`-capturing.

### 1.6 Invoice — "Place of delivery" not mandatory
- Remove required validation + asterisk from that field in the invoice form and its zod schema.

---

## WAVE 2 — Owner context chip + cross-module wiring (P2)

### 2.1 Primary owner chip = **referring clinic/doctor on the patient**
- Source: `patients.referring_doctor_id` (fallback `patients.clinic_id`).
- New shared component `PatientOwnerChip` wrapping `RelationalChip` with type `patient`-scoped icon → navigates to the doctor/clinic CRM page.

### 2.2 Placement (add chip next to patient/project identity block on):
- Patient detail header (right of age/gender) — primary target
- Notifications list rows (any notif referencing patient/case/invoice)
- Messages list + thread header
- Billing list + invoice detail
- Expenses list rows tied to a patient
- Patient ledger header
- Receipts list rows
- Appointments list + calendar tooltip
- Production dashboard job cards
- Dispatch dashboard rows
- Case requests list + detail
- Kanban cards (Global + Production)
- Action Center rows

### 2.3 Wiring audit
- Sweep for entities that render patient info without a chip. Add via a single hook `usePatientOwner(patientId)` so we don't scatter joins.
- Ensure every existing `RelationalChip` in these views has correct `type`/`id` so click → drawer/deeplink works.
- Remove duplicate chips where both patient and owner already render.

---

## WAVE 3 — Email audit + gap review (P3)

### 3.1 Provider audit
- Confirm Lovable Emails is the only path. Grep for `resend`, `RESEND_API_KEY`, `@resend`, and any connector calls; remove if present. (Current infra uses `send-transactional-email` + `auth-email-hook` + `process-email-queue` — Lovable-native.)
- Run `lint-notification-coverage.mjs` and add branded templates for any email-enabled events missing from `EMAIL_TEMPLATE_MAP`.

### 3.2 Trigger wiring check
For each notification event (invoice created/paid, case status change, appointment booked/changed, plan shared, production stage moved, receipt issued, signup approved, consent signed, etc.):
- Verify producer calls `notify()` with correct `event_type`
- Verify template exists and `is_email_enabled` is correct
- Verify `send-transactional-email` receives matching `templateName`

### 3.3 Runtime error sweep
- Fix the current `Cannot read properties of undefined (reading 'phases')` runtime error surfacing on `/messages`.
- Repro other console errors in Playwright and clean up.

### 3.4 Redundancy sweep
- Deduplicate any parallel email code paths, orphaned edge functions, and unused templates.

---

## Technical notes
- No schema changes expected except possibly a `patients.referring_doctor_id` index if missing.
- Caches to invalidate on preset save: `plan-preset-resolver` (both maps), react-query keys for `['preset', id]` and `['plan', id, 'sections']`.
- `asset_links` insert must use the bucket-relative `storage_path` (not signed URL) so re-signing works in shared/report contexts.
- All chip additions go through `RelationalChip` — no bespoke chip components.

## Deliverables per wave
- Wave 1: functional preset editor + fixed invoice validation. Ready to test uploads, table paste, template save, section rename sync.
- Wave 2: owner chip visible & navigable across all listed surfaces.
- Wave 3: audit report of email wiring + any removals + runtime error fixes.

Approve to start Wave 1.
