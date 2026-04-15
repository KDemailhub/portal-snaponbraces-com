

# Performance Fix + UX Polish — Make the App Fast and Friendly

## Performance Problems Found

### 1. Layout Re-fetches ALL Data on Every Route Change (Critical)
`Layout.tsx` line 74-77 has a `useEffect` that calls `fetchData()` on every `location.pathname` change. This fetches ALL patients, phases, plans, and case requests every time the user navigates anywhere — including clicking into clinical tabs. This is the primary cause of slowness.

**Fix**: Remove the `location.pathname` effect entirely. The realtime subscription already handles updates. Initial load + realtime is sufficient.

### 2. PatientDetail Waterfall Queries (Critical)
`loadPatient()` (lines 285-444) runs 8+ sequential queries in a waterfall: patient → phases → plans → sections + remarks → invoices + assets + case requests → audit logs → tasks. Each waits for the previous to finish.

**Fix**: Parallelize independent queries using `Promise.all`. Group into 2 rounds max:
- Round 1: patient data
- Round 2: Everything else in parallel (phases, invoices, assets, tasks, audit logs)

### 3. ClinicalFindingsPanel Loading Flash
`loading` starts as `true` (line 64) causing a flash on every tab switch. The `initialLoadDone` ref partially mitigates this but still shows a skeleton on first mount.

**Fix**: Start `loading` as `false` and only show skeleton if data hasn't loaded after 200ms (debounced skeleton).

### 4. `backdrop-blur` on Every Sticky Header
45 instances across 8 files. `backdrop-blur-sm` forces GPU resampling every frame during scroll — measurable jank on mid-range devices.

**Fix**: Replace `bg-card/80 backdrop-blur-sm` with `bg-card shadow-sm` on all sticky headers. Same visual separation, zero compositing cost.

### 5. No Code Splitting — All 50+ Pages Loaded Upfront
`App.tsx` eagerly imports every page. The initial bundle is massive.

**Fix**: Use `React.lazy()` + `Suspense` for all route pages except `Index` and `Auth`.

### 6. Realtime Subscriptions Stacking
Layout subscribes to 4 tables. PatientDetail subscribes to 4 more per patient. Each triggers full re-fetches. On navigation, old subscriptions may briefly overlap with new ones.

**Fix**: Already has cleanup, but `fetchData` in Layout should be debounced (300ms) to prevent rapid-fire re-fetches when multiple realtime events arrive simultaneously.

## UX Improvements

### 7. Instant Tab Transitions with Skeleton States
Replace the full-page "Loading case..." spinner with per-section skeletons so users see the page structure immediately while data loads.

### 8. Sticky Tab Bar on PatientDetail
The tab navigation scrolls away on mobile. Make it sticky below the header so users can switch tabs without scrolling back up.

### 9. Breadcrumb Context
Add lightweight breadcrumbs on sub-pages (Clinical Notes, Consent Forms, Procedures) showing: `Dashboard > {Patient Name} > Clinical Notes`

### 10. Keyboard Navigation
- `Esc` to go back from any detail page
- Tab switching with arrow keys on PatientDetail

## Files to Modify

| File | Changes |
|---|---|
| `src/components/Layout.tsx` | Remove pathname re-fetch, debounce realtime handler |
| `src/pages/PatientDetail.tsx` | Parallelize queries, skeleton loading, sticky tabs, remove backdrop-blur |
| `src/components/ClinicalFindingsPanel.tsx` | Fix loading initial state |
| `src/components/ClinicalWorkflowPanel.tsx` | Debounce data loads |
| `src/App.tsx` | Add React.lazy + Suspense for route splitting |
| `src/components/Header.tsx` | Remove backdrop-blur |
| `src/pages/Dashboard.tsx` | Remove backdrop-blur |
| `src/pages/PlanEditor.tsx` | Remove backdrop-blur |
| `src/pages/Settings.tsx` | Remove backdrop-blur |
| `src/pages/TeamManagement.tsx` | Remove backdrop-blur |
| `src/pages/UserDashboard.tsx` | Remove backdrop-blur |
| `src/components/ReportNav.tsx` | Remove backdrop-blur |

## Implementation Order
1. Remove Layout pathname re-fetch + debounce realtime (biggest perf win)
2. Parallelize PatientDetail queries
3. Remove all backdrop-blur instances
4. Add React.lazy code splitting
5. Fix ClinicalFindingsPanel loading flash
6. Skeleton states + sticky tabs + keyboard nav

## Expected Impact
- **Page transitions**: 2-3x faster (no Layout re-fetch blocking navigation)
- **PatientDetail load**: 40-60% faster (parallel queries instead of waterfall)
- **Scroll performance**: Smoother on all devices (no backdrop-blur compositing)
- **Initial load**: Smaller bundle via code splitting

