

## Full-application audit & uplift plan

I studied the codebase, RLS, schema, and memory. Here is what I found and what I will do — grouped, concrete, no fluff.

### A. Critical security & correctness (do first)

1. **`patient` role is not in `app_role` enum** — `useRole` exposes it and RLS uses `has_role(_, 'patient')`, but the role can never be assigned because the DB enum doesn't include it. Patient portal is effectively dead. **Fix:** add `'patient'` (and verify `coordinator`, `production`, `dispatch`, `designer`, `customer_agent`, `accounts`, `sales`, `receptionist`, `doctor`) to `app_role` enum; backfill `user_roles` for patient demo accounts.
2. **`recipient_overrides` jsonb on `aligner_treatments` is unused** — trim from inserts (already noted, still present in code). Low risk, code health.
3. **Linter sweep** — run `supabase--linter`; fix any function search_path / missing RLS warnings it reports (no destructive changes).
4. **Leaked-password protection** — enable HIBP via `configure_auth` (one toggle, big win).
5. **Storage policies** — confirm `case-files` bucket policies don't leak across patients for authenticated users (public read for share links is intended; authenticated path needs `can_access_patient`).

### B. Aligner ↔ workbench loop (last 10%)

6. **Plan-link badge in `PatientAlignersTab`** strip (Patient · Plan · Refinement #N · Active U/L) — already in `AlignerManageWidget`, mirror in tab header for parity.
7. **`PlanEditor` → "Tracking: U·12/20" chip** when an active treatment exists for that plan, deep-linking to `/patients/:id?tab=aligners`.
8. **Patient portal Aligners** — confirm read-only stage view, allow only "Confirm current stage + photo + note", hide Refinement/Adjust/Link-plan actions (already gated by RBAC, verify).

### C. Cross-module relational navigation

9. **Context chips parity audit** — every workbench tab (Plans, Notes, Aligners, Billing, Assets, Communications) shows the same chip strip: `Patient · Phase · Plan · Status`. Today, Aligners has it, Notes/Billing/Assets don't. Add a shared `<ContextChips>` component and mount it.
10. **Notification deep-links** — sweep `src/lib/notifications.ts` and edge functions for `/patient/` (singular), `/plan/`, `/case/` paths and align to actual routes (`/patients/:id`, `/patients/:id?tab=workbench&plan=:id`, etc.).
11. **Asset relational badges** — `GlobalAssets` already shows context chips; ensure aligner-uploaded photos (stored with `related_id = treatment_id`) get a `Aligner #N` chip and link back to the manage widget.

### D. Kanban & drag-drop

12. **Global Kanban** (`/kanban`) currently exists for cases. Extend to: Plans (status lanes), Production jobs (already partial), Aligners (Active/Paused/Completed/Superseded). Use existing `@dnd-kit` setup; new lanes only — no new module.
13. **Drag-drop file uploads** — verify `PageDropZone` is used in: Case Submission ✅, Plan Editor sections, Communications, Aligner stage confirm dialog, Clinical Notes attachments. Add where missing.

### E. Presets & templates completeness

14. **Email templates registry** — every domain event must have a template. Audit: `aligner-stage-due`, `aligner-overdue`, `appointment-reminder` (24h before), `consent-required`, `payment-overdue`. Add the missing ones to `transactional-email-templates/registry.ts` + matching tsx.
15. **Notification templates** (in-app) — same audit against `notification_templates` table; seed missing ones via insert.
16. **Form/field presets** — verify `tag-presets`, expense items, request types, plan presets, consent templates all seeded and editable in `PresetForms`. Already mostly there per memory; confirm aligner refinement reasons are presets too (currently hard-coded).

### F. Media handling

17. **Stage-confirm photos** flow: patient uploads → goes to `assets` with `related_id = treatment_id`, `tags=['patient-upload','aligner','stage-N']`. Confirm RLS lets patient INSERT (current policy requires `'patient-upload'` tag — verify dialog sets it).
18. **Audio/voice notes** in clinical capture — confirm `transcribe-audio` edge function still wired and `voice_recording_url` saved on `clinical_notes`.

### G. Speed

19. **Lazy-load** `PatientDetail` heavy tabs (already partially lazy) — verify Aligners, Billing, Assets only mount on tab activation.
20. **React Query cache** — single `QueryClient` with sensible defaults (`staleTime: 30s`, `gcTime: 5min`); audit `useAuthBootstrap`-shaped hooks for duplicate fetches.
21. **Index check** — confirm indexes exist on hot filters: `aligner_treatments(patient_id, status)`, `aligner_changes(treatment_id, aligner_number)`, `assets(related_id)`, `notifications(user_id, read_at)`. Add any missing.

### H. RBAC final pass

22. **`ProtectedRoute` allowedRoles** — audit every route in `App.tsx`: patient should only access `/`, `/patients/:id` (own), `/billing` (own invoices, read-only), `/messages` (own threads). Lock down everything else.
23. **Impersonation banner** — already present; verify it shows for admin viewing as patient.

### I. Polish bugs found while reading

24. `AlignerManageWidget` — verify refinement count query uses `.eq('status','superseded')` (just fixed, confirm).
25. Notification link path `/patient/` → `/patients/` sweep across edge functions and `notifications.ts`.
26. `email_templates` table has both `body` and `body_template` — pick one canonical column, deprecate the other in code.

### Execution order (single pass)
1. Migration: add missing enum values, indexes, drop `recipient_overrides` from default inserts via app code.
2. `configure_auth` — enable HIBP.
3. Code: shared `<ContextChips>`, `PlanEditor` tracking chip, `PatientAlignersTab` chip strip, notification path sweep, RBAC route lockdown, missing email templates + tsx.
4. Kanban lane extension.
5. Drag-drop coverage.
6. Linter pass + fix.
7. Acceptance walkthrough.

### Acceptance
- Patient demo logs in → sees only own data, can confirm stage with photo, sees overdue email after 1 day.
- Doctor in Plan Editor sees "Tracking: U·12/20" chip → clicks → lands on patient Aligners.
- Admin Kanban shows Aligner lane with active/superseded/completed treatments, drag updates status.
- Linter returns 0 critical; HIBP enabled.
- Every workbench tab shows the same chip strip.

