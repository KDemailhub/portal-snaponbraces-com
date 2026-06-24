## Goal

Make the consent flow consistent everywhere: one fullscreen builder-aware editor for view / edit / print, no auto-saved drafts, explicit per-row option editor for dropdown/radio/checkbox, and proper author + timestamp stamping. Keep all current cross-wiring (sign, ledger, share links, plan/findings linkage, realtime).

## Changes

### 1. Form builder — explicit options editor

`src/components/preset/FormBuilder.tsx` (`ElementRow`): replace the comma-separated `options` input for `dropdown` / `radio` / `checkbox` with a small `OptionListEditor`:

- one row per option = `Input` + trash button
- `+ Add option` button
- up/down reorder buttons
- "Paste comma-separated" power-user link that splits and appends

Stored shape stays `string[]` so all existing renderers (`BuilderForm`, `render-form-html`, public plan/journey views, share links) keep working with zero schema change.

### 2. Single consent table

Keep `patient_consents` as the only store. Migration adds three columns:

- `fields_response jsonb` — answers captured in the builder form
- `body_html_snapshot text` — frozen HTML at print time (so re-prints match what was actually issued)
- `printed_by uuid`, `printed_at timestamptz` (printed_at exists if missing on signed_consents path — add to patient_consents)

Plus a one-shot data move of any rows from `consent_drafts` → `patient_consents`, then drop `consent_drafts` (and the references in `backup-restore`, `types`, the migration that added `fields_response` there).

### 3. Fullscreen dialog re-pointed to `patient_consents`

`src/components/consent/ConsentGenerateDialog.tsx`:

- Reads/writes `patient_consents` (not `consent_drafts`).
- Accepts an optional existing `consentId` so "Edit" on a saved row reopens the same row with its `fields_response`, `editable_html`, and template `fields`.
- **No row is created on open.** Insert happens only on Save draft or Print & save. Closing without either persists nothing.
- On Save: writes `editable_html`, `fields_response`, `status='draft'`, `author_id = auth.uid()`, `created_at` stamped (or `updated_at` on update).
- On Print: same + `body_html_snapshot`, `printed_by`, `printed_at`; opens print window with the same `renderFormToHtml` block already wired in; also writes the existing `patient_notes` ledger entry. The placeholders + structured field answers are part of the snapshot so re-prints are faithful.
- Header chip shows `Saved dd/MM/yyyy HH:mm · by <name>` and `Printed dd/MM/yyyy HH:mm · by <name>` resolved from `profiles`.

### 4. Clinical Consent panel rewired

`src/components/clinical/ConsentFormEditor.tsx`:

- "Generate" no longer inserts; it opens `ConsentGenerateDialog` with `template`, `patientId`, resolved placeholders, treatment-plan + finding links, and a callback that refreshes the list once a draft/print actually persists.
- Each list row drops the inline textarea editor; "Edit" and "Print" both open `ConsentGenerateDialog` with the existing `consentId` (Print opens it pre-armed and clicks Print).
- "Sign" stays as-is (updates `status='signed'` + `signed_at`).
- New "Delete" button on rows that are `draft` AND not printed AND not signed, scoped to the author or admin via RLS.
- List shows saved/printed timestamps and author name.

### 5. Cross-wiring kept intact

- `usePresetsLive('consent_templates')` — unchanged.
- Catalogue edit sheet embed of `ConsentForms` — unchanged.
- Share / public plan + journey views read `presets.fields` (renamed labels propagate). No change.
- Shipments, calendar, appointment-change loop, notifications, RBAC, email infra (`info.inkd.snaponbraces.com`) — untouched.
- Aligner tracking + appointment calendar — untouched (the change is scoped to consents + builder UI).

## Technical notes

- Migration is additive on `patient_consents`, then `DROP TABLE consent_drafts` after a one-shot `INSERT ... SELECT` move keyed on `patient_id + created_at`.
- RLS on `patient_consents` already uses `can_access_patient(patient_id)`. Add a delete policy gated to `status='draft' AND printed_at IS NULL AND signed_at IS NULL AND (author_id = auth.uid() OR has_role(auth.uid(),'admin'))`.
- Regenerated `types.ts` will drop `consent_drafts`; the only code path that referenced it (`ConsentGenerateDialog`) is being rewritten in the same change.
- `OptionListEditor` is a tiny local component inside `FormBuilder.tsx`; no new file.

## Out of scope

- Touch-signature pad UI (signature element still renders a print line).
- Auto-mapping `fields_response` into billing/notes (separate request).
- Any email/template work — domain stays `info.inkd.snaponbraces.com`.
