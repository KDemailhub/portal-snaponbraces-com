

## Diagnosis

The slowness + flickering on Patient Detail / Clinical workflow is caused by structural issues, not data volume. Even with the small seed I created, it's already laggy — at 10× data it will be unusable.

### Root causes (verified from code review)

1. **`Layout.tsx` global fetch storm**
   - On every mount and on **every realtime event** (patients/phases/treatment_plans/case_requests), it re-fetches **ALL patients + ALL phases + ALL plans + ALL case_requests** unbounded, then filters client-side.
   - 300ms debounce is too short — any burst of writes (seed, conversion, plan edit) causes overlapping refetches → state churn → entire app re-renders → flicker.
   - This runs even on pages that don't need it (Billing, Production, Settings).

2. **`PatientDetail.tsx` waterfall loading**
   - Loads phases → then plans → then sections → then findings → then notes → then procedures → then invoices → then jobs sequentially with separate `useEffect`s, each setting state independently. Each `setState` re-renders the whole 1000+ line component.
   - No skeleton; instead conditional `Loading…` text swaps between sections → visible flicker.
   - Realtime subs duplicated across child components re-trigger the same fetches.

3. **No query cache**
   - Every navigation refetches everything from scratch. React Query is installed but unused for these reads.

4. **Heavy components mounted always**
   - `CommandPalette`, `CommunicationHub`, `RecentlyViewedStrip`, multiple Dialogs all mount on Layout regardless of route.

5. **Realtime over-subscription**
   - Layout + Dashboard + PatientDetail + CaseGraph each open their own channel listening to the same tables → 4× event handlers fire per write.

### Other improvements I recommend (matching your vision)

- **Universal "Project" command bar** with `Cmd+K` — already exists but slow to open because it loads all entities every time. Move to react-query with `staleTime`.
- **Stage SLAs & bottleneck heatmap** on CaseGraph — color stages red when `daysInStage > threshold` per stage type (already partially there, formalize).
- **Auto-tasks per stage** — when a case enters "Rx" stage, auto-create "Send Rx to lab" task; when "Estimate" → auto-create "Collect deposit". Closes the loop without manual nagging.
- **Patient timeline export** — single PDF combining findings + plan + invoices + production status for handoffs / referrals.
- **Bulk impersonation seeding** — one-click create demo users for each role with pre-set passwords (you asked earlier).
- **Offline-first patient view** — cache last 20 viewed patients in IndexedDB so PatientDetail opens instantly even on slow networks.

---

## Plan

### Phase 1 — Kill the flicker (performance core)

**1.1 Strip Layout.tsx down**
- Remove the global patients/phases/plans fetch from `Layout.tsx`. Sidebar will receive empty arrays initially and lazy-load via react-query when opened.
- Move sidebar data fetching into `Sidebar.tsx` using `useQuery` with `staleTime: 60_000` and a single subscription that only invalidates the cached key.
- Remove `case_requests` fetch from Layout (Sidebar doesn't need it; Dashboard already has its own).

**1.2 Introduce react-query for all clinical reads**
- Wrap `PatientDetail`'s phases/plans/findings/notes/procedures/invoices/jobs fetches into `useQueries` (parallel, not waterfall) with shared cache keys like `['patient', id, 'findings']`.
- `staleTime: 30s`, `gcTime: 5min`. Navigating away + back is instant.
- Replace per-section `Loading...` text with a single skeleton shell that renders structure immediately → no flicker.

**1.3 Consolidate realtime**
- One central `useRealtimePatient(patientId)` hook that opens a single channel filtered by `patient_id=eq.{id}` and invalidates only the affected query keys. Remove duplicate channels in child components.
- Layout-level realtime listens only to `patients` table (for sidebar list) with 1s debounce.

**1.4 Lazy-mount heavy chrome**
- Wrap `CommandPalette`, `CommunicationHub`, `RecentlyViewedStrip` in `React.lazy` + `Suspense`. They mount on first interaction, not on page load.

### Phase 2 — Database performance

**2.1 Add critical indexes** (migration):
- `clinical_findings(patient_id, is_deleted)`
- `clinical_notes(patient_id, is_deleted)`
- `procedure_records(patient_id)`
- `invoices(patient_id, is_deleted)`
- `production_jobs(patient_id)` (if column exists)
- `phases(patient_id, is_deleted)`
- `treatment_plans(phase_id)`
- `plan_sections(plan_id)`
- `appointments(patient_id, appointment_date)`

**2.2 Add `select` projections** — replace `select('*')` with explicit columns in hot paths (PatientDetail, Layout, Sidebar) to cut payload by ~60%.

### Phase 3 — Vision enhancements

**3.1 Stage-aware auto-tasks** — DB trigger on `case_requests.status` change + on first finding/plan/invoice insert creates `tasks` rows automatically. Surface in CaseGraph rail.

**3.2 SLA heatmap on CareFlow timeline** — per-stage thresholds (e.g., Diagnosis: 2d, Rx: 1d, Mfg: 7d). Stages exceeding threshold render red with tooltip "X days over SLA".

**3.3 Demo role users** — one-click button in Settings (admin only) seeds `dr.demo@kdx.test`, `lab.demo@kdx.test`, `accounts.demo@kdx.test`, `reception.demo@kdx.test` etc. with `Demo@2024!` and pre-assigned roles + entity assignments. Lets you impersonate-test instantly.

**3.4 Patient handoff PDF** — "Export case PDF" button on CaseGraph generates one-page summary (demographics + findings + active plan + balance + next step) using existing print engine.

### Phase 4 — Verify

- Open Patient Detail → no flicker, sections appear together via skeleton then fill.
- Switch between 3 patients rapidly → instant on second visit (cache).
- Trigger a write (add finding) → only Findings section updates, no whole-page rerender.
- Network panel: page load goes from ~12 requests to ~6 parallel; subsequent navigations 0–2.

### Files touched

- `src/components/Layout.tsx` — strip global fetches
- `src/components/Sidebar.tsx` — own its data via react-query
- `src/pages/PatientDetail.tsx` — react-query + skeleton + parallel queries
- `src/pages/CaseGraph.tsx` — share react-query cache (no extra fetches)
- `src/hooks/useRealtimePatient.ts` — new consolidated hook
- `src/App.tsx` — lazy-load Command/Comm/Recent
- New migration: indexes + auto-task triggers
- `src/pages/Settings.tsx` — "Seed demo users" admin button
- New edge function: `seed-demo-users`

