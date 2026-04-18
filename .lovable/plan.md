

# Full-App Stabilization Pass

## A. Critical bugs (root causes of "findings not loading" + flicker)

1. **`findingsReloadKey` remounts the whole panel** — every voice extract bumps the key, which destroys `ClinicalFindingsPanel`, resets `initialLoadDone`, and re-shows the loading state → visible flicker. Replace with an imperative refresh: pass `reloadSignal` (number) and trigger `loadFindings()` inside an effect; never remount.
2. **`loadFindings` swallows errors and never resets state on empty result** — when `data` is `null`/error, findings list keeps stale data; loader can also stay true if `await` throws. Wrap in try/catch/finally, always `setFindings(data ?? [])`, always clear loader.
3. **Same pattern bug in `TreatmentPlanOptionsPanel.loadOptions` and `ProcedureExecutionInline.loadProcedures`** — same try/catch/finally + `data ?? []` fix.
4. **`useEffect` deps include the callback** but `useCallback` deps include `patientId`, so each new `patientId` triggers a fresh load (good) — confirm guard `if (!patientId) return` runs *before* `setLoading(true)` to avoid spurious flicker on transient empty IDs (already partly there; tighten).
5. **`ClinicalWorkflowPanel.loadProcedures/loadConsents/loadNotesCount`** fire on every `patientId` change but have no abort — racing requests when switching patients can show stale counts. Add an "ignore stale" guard via a ref id.
6. **`ProcedureExecution.tsx` insert references non-existent column `surface`** — `procedure_records` schema in the DB has no `surface` column, the insert will silently fail with RLS/column error. Remove `surface` (and similarly verify `anesthesia_type` exists — it does).

## B. Profile lookups still hitting restricted `profiles` table

After the earlier RLS hardening, non-admins can only `SELECT` their own row in `profiles`. These call sites still query `profiles` and break for non-admins:

- `src/lib/assignee-options.ts` → switch to `profiles_public` for the base list (keeps `email` only for admins via a separate admin-only enrich).
- `src/pages/CRMHub.tsx` (admin-only page — fine, leave as-is).
- `src/pages/TeamManagement.tsx` (admin-only — leave).
- `src/pages/Profile.tsx` (own row — works).
- `src/pages/ProductionPipeline.tsx`, `ProductionJobEntry.tsx` (own row — works).
- `src/pages/Auth.tsx` (own row — works).
- `src/lib/notifications.ts`, `src/lib/crm-resolve.ts`, `src/pages/Billing.tsx`, `src/lib/case-conversion.ts` (server-side / admin contexts; verify they run from edge functions or admin-only flows).

Action: only patch `assignee-options.ts` (used in PatientDetail by all roles).

## C. Incomplete / risky flows to harden

- `ClinicalFindingsPanel.deleteFinding` uses hard `DELETE` instead of soft-delete (`is_deleted = true`) — DB schema has `is_deleted` column. Switch to soft-delete for parity with rest of app + Archives restore.
- `TreatmentPlanOptionsPanel.deleteOption` same (hard delete) — switch to soft-delete; AdminArchives already supports plan_option restore.
- `ProcedureExecution.tsx` standalone page — replace `window.confirm` deletes/state changes with a confirm dialog later (low priority); for now just fix the `surface` insert error.
- `ClinicalNotes.tsx`, `ConsentForms.tsx`, `ExpensesList.tsx`, `BillingList.tsx` use `window.confirm()` — keep, but ensure soft-delete (already done).
- `useAuth.tsx` calls `supabase.auth.getSession()` AFTER subscribing to `onAuthStateChange`, which can race and double-set loading. Subscribe first, then `getSession` (already in correct order — confirmed).

## D. Realtime hygiene

- `KioskCheckIn.tsx` uses both a 30s `setInterval` AND a realtime channel — drop the polling, keep the channel.
- `Layout.tsx` realtime is debounced (good). No change.

## E. ErrorBoundary upgrade

`ErrorBoundary` only forces a full page reload. Upgrade to: show error + "Try again" (resets state without reload) + "Reload page" + log to console with stack. Prevents losing unsaved form state on non-fatal renders.

## F. Security

Run a security scan after the changes. No new RLS-affecting schema changes required in this pass.

## Files to change

| File | Change |
|---|---|
| `src/components/ClinicalFindingsPanel.tsx` | Try/catch/finally in loadFindings; soft-delete; accept `reloadSignal` prop |
| `src/components/TreatmentPlanOptionsPanel.tsx` | Try/catch/finally in loadOptions; soft-delete option |
| `src/components/ProcedureExecutionInline.tsx` | Try/catch/finally in loadProcedures; stale-request guard |
| `src/components/ClinicalWorkflowPanel.tsx` | Replace `findingsReloadKey` (no remount) with `reloadSignal` prop; stale-id guard for procedures/consents/notes |
| `src/pages/ProcedureExecution.tsx` | Remove non-existent `surface` column from insert; soft-delete pattern |
| `src/lib/assignee-options.ts` | Use `profiles_public` for non-admin listing; keep admin path as-is |
| `src/pages/KioskCheckIn.tsx` | Remove redundant 30s polling interval |
| `src/components/ErrorBoundary.tsx` | Add "Try again" reset action + better presentation |

## Verification

1. TypeScript build clean.
2. Run security scan; confirm no new findings.
3. Manual flow check (described to user, no browser tool):
   - Open a project → Clinical tab → Findings list loads with no flicker.
   - Use Voice-to-Clinical → new findings appear without panel remount.
   - Finalize a plan → procedures appear in Execution tab.
   - Delete a finding → soft-delete reflects, restorable from Archives.

## Out of scope (will note for the user)

- Full TanStack Query migration (large refactor; deferred).
- Replacing all `window.confirm()` with shadcn AlertDialog across the app (cosmetic; deferred).
- New features (kept stable; this pass is bug-fix only).

