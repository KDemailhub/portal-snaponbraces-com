

## Performance, Polish & Versatility Pass

The app is functionally complete but feels slow because the landing hub fires too many parallel queries on every render, the sidebar re-subscribes to realtime aggressively, and search has no caching layer. Here's a focused plan to make it snappy without losing features.

---

### Part A — Speed (the biggest wins)

1. **Tame the landing hub waterfall.** On `/`, today we fire ~12 HEAD/GET counts in parallel (case_requests, agent_alerts, feature_flags, production_jobs, clinical_findings, appointments, consents, invoices ×3, etc.). Consolidate into:
   - One `dashboard_counts` Postgres RPC that returns all counts in a single round-trip (server-side aggregation, ~1 query vs 12).
   - React Query `staleTime: 60_000` + `gcTime: 5min` so revisiting the hub is instant.
2. **Lazy-mount sidebar data.** Sidebar currently fetches patients/phases/plans/case_requests on mount even when the side panes are closed. Defer those queries until the user opens the panel (`enabled: panelOpen`). Realtime subscription already exists — keep it but debounce to 2s.
3. **Search cache + prefetch.** `HubLiveSearch` already has a 30s in-memory cache; extend it:
   - Persist last 50 picks in `sessionStorage` so reopening the hub shows recents instantly.
   - Prefetch patient detail on row hover (250ms delay) using existing `prefetchPatient` helper.
4. **Realtime scoped to pinned entity only.** `useRealtimePatient` is correct; audit `Layout.tsx` and `Sidebar.tsx` to remove any global table-wide channel subscriptions that fire on every row change.
5. **Bundle trimming.** Audit `App.tsx` for routes that aren't lazy-loaded; convert the heavy ones (PlanEditor, CaseGraph, ProductionPipeline, CRMHub, ReportView) to `React.lazy` with Suspense skeletons.
6. **React Query defaults.** Set global `defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: 1 } }` in `main.tsx`. Today every refocus triggers a full refetch storm.

### Part B — Search & navigation behaviour

7. **Local-first search routing (no AI unless needed).** `IntentBar` already short-circuits with the local parser — extend the parser dictionary so common navigation phrases ("billing", "invoices", "patient sarah", "graph", "kanban", "production") never touch the AI gateway. AI fires only on `?` suffix or when the local parser confidence < 0.6.
8. **Context-chip cross-module jumps.** When a patient is pinned, all chips (Billing, Schedule, Findings, Aligners, Graph) become one-click jumps that include the patient context — no re-search needed.
9. **Recents row in the hub.** Surface the last 6 visited entities (already tracked in `useRecentlyViewed`) right under the intent bar for instant re-entry.

### Part C — Versatility additions

10. **Universal "Open in stack" action.** From any page (Patient detail, Billing, Production), a small floating button stacks that entity into the hub workspace — letting users pivot between modules without losing state.
11. **Keyboard map overlay.** `?` from anywhere opens a shortcuts cheatsheet (already partly built in `ShortcutsOverlay.tsx` — wire `?` key globally).
12. **Quick-create from chips.** Long-press / right-click on a chip opens an inline create form (new patient, new invoice, new task) without leaving the hub.

### Part D — Security hardening

13. **Run the Supabase linter** and fix anything it flags (especially missing RLS, function search_path warnings).
14. **Enforce schema-locked report builder.** Confirm `report-spec.ts` rejects any column not in the allowlist — add Zod parse + unit test.
15. **Confirm-diff on AI mutations.** `ConfirmDiffDialog` exists; wire it into every AI-proposed write path (currently only a few).
16. **Rate-limit `classify-intent`.** Add a simple per-user `EdgeRuntime.waitUntil`-friendly counter (e.g., 30 calls/min) to prevent abuse.
17. **Tighten RLS audit** on the new `agent_alerts` table — verify role_scope filter is enforced server-side, not just in the query.

### Part E — What's still missing / nice-to-have

- **Offline cache for static lookups** (presets, tag lists) via React Query `persistQueryClient`. Big perceived speed win.
- **Optimistic UI** on pin/unpin, task toggle, invoice mark-paid (instant feedback).
- **Toast → undo** for destructive actions (already started in `undo-toast.ts` — extend to all delete flows).
- **Empty states with CTAs** on every list page when data is sparse, instead of blank screens.
- **Mobile pass:** the WidgetStack drawer on mobile needs swipe-to-dismiss and one-card-at-a-time mode.

---

### Execution order (single pass, no breakage)

```text
1. Hub: dashboard_counts RPC + React Query defaults     (biggest perceived win)
2. Sidebar: defer queries + debounce realtime           (eliminates idle work)
3. Lazy-load heavy routes + Suspense skeletons          (faster first paint)
4. Search: extend local parser + recents + prefetch     (zero-AI navigation)
5. Universal "open in stack" + keyboard overlay         (versatility)
6. Supabase linter sweep + RLS audit + rate limit        (security)
7. Optimistic UI + undo toasts + empty states           (polish)
```

### Acceptance checks

- Landing hub renders in <500 ms on warm cache; <1.2 s cold.
- Typing a known module name ("billing", "kanban") routes instantly with zero network call.
- Sidebar opens with no extra fetches until a pane is expanded.
- Linter returns 0 errors; RLS audit clean.
- AI gateway hit count drops by ~70% in normal navigation.
- All existing features remain reachable; no regression in routes.

### Out of scope (still deferred)

- Local LLM (covered by extended deterministic parser).
- Framework migration.
- Patient-facing command bar.

