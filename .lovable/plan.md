
## What this points to

This is not mainly a dental-chart problem.

The dental chart can add some UI cost, but the bigger issue is that the clinical workflow still loads through a fragmented data layer:

- `PatientDetail.tsx` is still a very large stateful page doing a heavy initial bootstrap.
- Findings, plan options, procedures, tasks, assets, audit logs, appointments, production, profiles all still have their own fetch/update patterns.
- `useRole()` still queries `user_roles` and often `user_assignments` in every component that uses it. Your network trace already shows repeated `user_roles` requests for the same user.
- Some counts still poll every 30s (`BottomNav`) while notification UI also fetches separately.
- Clinical panels still use local `useEffect` fetching and full reloads after mutations instead of one shared cached source of truth.

So the app is functionally connected, but it is not yet performance-integrated. That is why it feels slow/glitchy even with small data.

## Current reality

- The business flow exists: project → findings → plans → execution → billing → production → notifications.
- The performance architecture is incomplete.
- As data grows, this will degrade further unless the data-loading model is redesigned.

## Plan

### Phase 1 — Find the real bottleneck precisely
1. Profile the patient workbench and clinical workflow route with browser performance + network timing.
2. Check backend analytics/logs for slow table reads, repeated auth/role lookups, and slow policy/query paths.
3. Separate the delay into:
   - frontend rerender cost
   - repeated role/auth requests
   - slow database reads
   - realtime/polling churn

### Phase 2 — Fix the real root cause first: auth/role/scope churn
1. Create a single app-level auth bootstrap/provider that resolves:
   - session
   - role
   - active impersonation
   - assignments/scope
2. Refactor `useRole()` and `useUserScope()` to read from that shared provider instead of hitting the backend from every component.
3. Replace repeated unread/pending polling with shared cached queries or realtime-driven counters.

Expected result: a lot of duplicate requests disappear across the whole app, not just clinical screens.

### Phase 3 — Rebuild Patient Detail as a staged data loader
1. Split `PatientDetail` into route-level sections/hooks instead of one large page-level loader.
2. Only load the minimum shell first:
   - patient header
   - phases
   - active plan identity
3. Load heavy sections only when their tab is opened:
   - clinical workflow
   - billing
   - production
   - timeline
   - appointments
   - tasks
4. Use React Query everywhere with:
   - stable keys
   - `staleTime`
   - `gcTime`
   - `placeholderData` / keep previous data
   - targeted invalidation after writes
5. Remove `select('*')` from hot paths and fetch only needed columns.

Expected result: the page becomes responsive immediately instead of waiting for all secondary data.

### Phase 4 — Rebuild Clinical Workflow around one shared cache
1. Replace local `useEffect` loaders in:
   - `ClinicalFindingsPanel`
   - `TreatmentPlanOptionsPanel`
   - `ProcedureExecutionInline`
   with shared query hooks.
2. Load only the active clinical sub-tab first:
   - Findings first
   - Plans only when opened
   - Execution only when opened
3. Mutations should update cache directly instead of doing full refetches:
   - save finding
   - save plan option
   - finalize plan
   - start/complete procedure
4. Provider-name enrichment should be batched once, not per panel.
5. Keep previous tab data visible while background refresh happens to eliminate flicker.

Expected result: Findings / Plans / Execution stop feeling like three separate slow mini-apps.

### Phase 5 — Optimize the dental chart properly
This is secondary, not primary, but should still be cleaned up.

1. Memoize tooth-summary computation from normalized findings/procedure data.
2. Render lightweight tooth cells first; only build heavy tooltip content on hover.
3. Keep chart state isolated so typing/saving in findings does not rerender the full chart tree.
4. If needed, separate:
   - chart summary
   - findings ledger
   - procedure ledger
   into independent memoized components.

Expected result: the chart stays smooth even with more findings and procedures.

### Phase 6 — Backend/query hardening
1. Review missing indexes for clinical hot paths, especially:
   - `treatment_plan_options(patient_id, is_deleted, status)`
   - `procedure_records(patient_id, is_deleted, status)`
   - `patient_consents(patient_id, is_deleted, status)`
   - `clinical_notes(patient_id, is_deleted)`
   - `tasks(patient_id, status)`
   - `assets(case_id, is_deleted)`
   - `case_requests(patient_id, is_deleted)`
   - `user_roles(user_id)`
   - `user_assignments(user_id, expires_at)`
2. If the route still needs too many round trips, create a backend summary path for the patient workbench so the client does not assemble everything manually.
3. Only consider upgrading backend instance size if logs show compute saturation after code/query fixes.

### Phase 7 — Full “usable app” stabilization pass
After the clinical fixes, do one app-wide stabilization pass for consistency:

1. Remove remaining duplicate polling/realtime listeners.
2. Convert other major modules to shared cached queries.
3. Standardize loaders/skeletons so screens never flicker between empty/loading/loaded states.
4. Add end-to-end smoke coverage for the full dental workflow:
   - create/open project
   - add findings
   - create/finalize plan
   - execute procedures
   - generate invoice
   - add receipt
   - create production job
   - move through production
   - notifications update
   - impersonation still works

## My recommendation

Do not do another small patch inside the existing clinical components.

The right move is a structured stabilization project:
1. central auth/role/scope provider
2. staged patient workbench loader
3. shared cached clinical data hooks
4. query/index hardening
5. app-wide responsiveness sweep

That will answer both of your questions:
- why clinical is slow now
- how to make the entire app fully usable, integrated, and scalable

## Deliverables I would implement next
- one-time auth/role bootstrap layer
- refactored `PatientDetail` data architecture
- shared clinical query hooks
- optimized dental chart rendering
- backend index migration for clinical paths
- full workflow smoke tests for reliability

## Acceptance criteria
- opening a project feels immediate
- Findings tab loads fast without blocking Plans/Execution
- switching clinical tabs is near-instant after first load
- no visible flicker on save/update
- duplicate `user_roles`/assignment requests disappear
- repeated background polling is minimized
- workflow remains fast with much larger demo data
