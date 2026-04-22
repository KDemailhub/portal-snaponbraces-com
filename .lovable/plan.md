

## Speed, responsiveness & cleanup pass

Targeted fixes that remove duplicate work, silence the ReasonDialog warning, and cut wasted CPU/network on every page.

### 1. Fix the `ReasonDialog` ref warning (console noise on every patient open)

Symptom in console:
```
Warning: Function components cannot be given refs.
Check the render method of `ReasonDialog`.
```

Root cause: `ReasonDialog` is a plain function component, but Radix `Dialog` machinery (used inside it) forwards an internal ref through the tree in some render paths, hitting the function boundary.

Fix: convert `ReasonDialog` to use `React.forwardRef` and pass the ref through to the outer `<Dialog>` via a no-op (Radix Root accepts no DOM ref, so we attach the ref to a hidden span only when present, or simply accept-and-ignore via `forwardRef`). Result: warning eliminated, no behavior change.

Files: `src/components/ReasonDialog.tsx`.

### 2. Stop `BottomNav` from running on desktop

Today: it's `md:hidden` in CSS, but the component still:
- subscribes to a Supabase realtime channel (`bottomnav-cases-${user.id}`)
- polls `case_requests` count every 120 s
- runs `useNotifications` listeners

Fix: add a `useIsMobile()` early return so the entire component (and its data fetching) is inert above the `md` breakpoint. Saves one open WebSocket channel and a recurring query for every desktop user.

Files: `src/components/BottomNav.tsx`, uses existing `src/hooks/use-mobile.tsx`.

### 3. Eliminate duplicate realtime channel on `PatientDetail`

`PatientDetail.tsx` opens `patient-detail-${id}` (for assets/invoices/plan_sections) and ALSO calls `useRealtimePatient(id)` which opens `patient-${id}` listening to invoices, jobs, appointments, etc. — `invoices` is subscribed twice.

Fix: drop the `invoices` listener from the local channel in `PatientDetail` (the consolidated hook already handles it via React Query invalidation; switch the local invoice list to a React Query cache or just refetch on invalidation). Net: one fewer redundant WebSocket subscription per patient page.

Files: `src/pages/PatientDetail.tsx`.

### 4. Sidebar phases query: stable cache key

`queryKey: ['sidebar', 'phases', patientIds.join(',')]` creates a brand-new cache entry whenever the patient list reorders or grows by one — causing churn and re-fetching all phases.

Fix: hash `patientIds` (sorted) once and use the hash in the key, plus only fetch phases for *expanded* patient ids (not all 200). Cuts payload from “all phases for all patients” to “phases for the patients you expanded.”

Files: `src/components/Sidebar.tsx`.

### 5. Notifications provider: tighten polling/listener overlap

Quick audit pass on `useNotifications` to ensure it does not both poll and subscribe; collapse to one realtime channel + on-mount initial fetch (already mostly correct — confirm and patch only if a duplicate is found).

Files: `src/hooks/useNotifications.tsx` (only if duplication is confirmed during implementation).

### 6. Lower-priority cleanup (no behavior change)

- `RecentlyViewedStrip` — already fine, no change.
- Confirm `RootAdminBoot` runs once and not on every render (already a no-render component, OK).
- Add `staleTime: 60_000` to the `case_requests` count fetch in BottomNav (after the desktop guard).

### Out of scope for this pass

- TypeScript `no-explicit-any` cleanup (cosmetic, 422 warnings — large mechanical refactor; flag for a future dedicated pass).
- Migrating `case-files` storage bucket to private + signed URLs (already discussed, deferred per your earlier choice — high regression risk).

### Expected impact

- One less WebSocket subscription per desktop session (BottomNav).
- One less duplicate `invoices` listener on every patient page.
- Smaller, cache-friendly sidebar phase query.
- Console cleared of the recurring `ReasonDialog` ref warning.
- No UX regression — purely internal performance and hygiene.

