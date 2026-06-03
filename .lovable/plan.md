## What I found

### 1. Lifecycle showing "pending" everywhere (image 1)
`LifecycleTimeline.tsx` lines 258–259 render the raw `domain_events.status` column as a badge whenever it isn't `'processed'`. That column is the **event-bus dispatch state** ("pending → processed → failed"), not a business status. Every event starts as `pending` until the dispatcher worker picks it up, so the UI is leaking infrastructure plumbing as if it were case status. There is no user value in showing it.

Additionally the timeline only shows narrative for events but never surfaces a true "lane" tone for clinical procedure transitions (procedure_record.completed etc.), so a *completed* procedure shows on the Clinical tab without a green/done marker.

### 2. Clinical module shows completed procedure (image 2)
The reconciliation ledger already groups procedure events correctly — that part is fine. The disconnect is purely the Lifecycle badge described above: procedure is `completed` in the ledger but Lifecycle shows the parent `treatment_plan_option.executed` event still tagged `pending` because the dispatcher hasn't flipped status.

### 3. PlanEditor back/cancel glitch (image 3 + code)
`PlanEditor.tsx`:
- `isEditing` is initialised from `searchParams.get('edit') === '1'` (line 100).
- Cancel handler (line 1126) only calls `setIsEditing(false)` and reloads — it never clears `?edit=1` from the URL.
- The header back-arrow (`BackButton`) does a browser `history.back()`. Because `?edit=1` is still in the current entry, going back/forward re-mounts the page with edit mode on; a second back finally leaves.

Same pattern exists in a couple of other "view ↔ edit" pages I want to audit (workbench / invoice / consent).

### 4. Wider production-readiness sweep (no AI/Cloud cost increase)
Scope, all read-only changes or pure frontend wiring:

- **URL ↔ state sync**: any page that mirrors a sub-mode (`edit`, `tab`, `mode`) in the URL must clear it on cancel/close so back-button is single-press.
- **Domain event display**: stop leaking `status='pending'` anywhere users see it; only show when `failed`.
- **Duplicate event emission**: `treatment_plan_option.executed` + `procedure_record.completed` are both emitted from `services/clinical.ts` and `apply-clinical-proposal.ts`; verify one source of truth.
- **Realtime channels**: confirm `useRealtimePatient` covers `procedure_records`, `clinical_findings`, `patient_notes`, `treatment_plan_options`, `domain_events` and is not double-subscribing.
- **Settings/Presets wiring**: verify `useClinicalColorMap` invalidates when a preset is edited in `PresetForms`; verify `useNavCounts` updates when notification settings change.
- **Uncapped queries**: run `scripts/lint-uncapped-queries.mjs` and add `.limit()` to anything new.
- **Notification coverage**: run `scripts/lint-notification-coverage.mjs`.
- **Supabase linter + security scan**: run both, fix anything new.
- **Vitest**: run full suite.

No DB migrations, no edge function changes, no new dependencies — so zero incremental AI or Cloud cost.

## Changes

### A. Lifecycle (`src/components/LifecycleTimeline.tsx`)
- Remove the raw `ev.status` badge for `'pending'`; only show a small red `failed` chip when `ev.status === 'failed'`.
- Add a tone for completion events (`*.completed`, `*.paid`, `*.delivered`) — green dot on the timeline rail.
- Add a "Clinical" lane filter rule for `procedure_record` aggregate too (currently missing).

### B. PlanEditor (`src/pages/PlanEditor.tsx`)
- Cancel handler: also `navigate(\`/plan/${id}\`, { replace: true })` to strip `?edit=1`.
- Edit button: push `?edit=1` with `replace: false` so a single back exits edit mode cleanly.
- BackButton wrapper: if `isEditing && dirty`, prompt confirm; else strip `edit` param and navigate back once.

### C. Audit pass on the same pattern
Quick scan + same fix in: `PatientDetail` tabs (`?tab=…` already clean), `Billing` invoice view/edit toggle, `ConsentForms` edit toggle, `ProductionJobEntry`, `PresetForms`. Apply identical "clear sub-mode on cancel + replace history on toggle" rule wherever needed.

### D. Validation
- `npm run lint` + `bunx vitest run`
- `scripts/lint-uncapped-queries.mjs`, `scripts/lint-notification-coverage.mjs`, `scripts/lint-project-surfaces.mjs`
- `supabase--linter` + `security--run_security_scan`
- Manual smoke in preview: plan edit → cancel → back (single press); clinical ledger; lifecycle no longer shows "pending".

## Files likely touched
- `src/components/LifecycleTimeline.tsx`
- `src/pages/PlanEditor.tsx`
- `src/components/BackButton.tsx` (only if needed for dirty-guard)
- Small touch-ups in the 3–4 other view/edit pages above
- `docs/production-readiness-report.md` updated with sweep results

No DB, no edge functions, no new deps.
