# Production-Readiness Hardening Plan

A focused audit found 38 issues. Below is a prioritized, phased remediation plan grouped by risk and impact. Each phase ships independently and is verifiable.

## Phase 1 — P0: Security & Performance Critical (must ship first)

**1. Dashboard query collapse (biggest risk)**
- `src/pages/Dashboard.tsx`: replace `select('*') from patients` and full-table `invoices` loads with:
  - Server-side RBAC filter (`company_id` / `user_id` scoped) instead of client-side `canAccessPatient()` post-filter.
  - Aggregate KPI queries (`select('id', { count: 'exact', head: true })`) instead of loading rows.
  - 90-day window + `.limit(500)` on invoices.
  - Debounce `fetchData` (collapse 9 realtime triggers into one trailing call within 500ms).
- Wrap `fetchData` in `useCallback`; fix stale-closure in realtime subscription.

**2. Server-side RLS audit for `patients`**
- Verify RLS policy enforces `can_access_patient(auth.uid(), id)` for SELECT for every non-admin role; tighten if any role currently sees all rows.
- Run `supabase--linter` + `security--run_security_scan`; fix any new findings.

**3. Critical test scaffolding (smoke level, not exhaustive)**
- Add Vitest tests for `services/billing.ts` (`preflightInvoice`, `createInvoice`, `recordReceipt` happy + duplicate paths) and `lib/access-control.ts` (`checkAccess` for each role).

## Phase 2 — P1: Wiring, Realtime, Types

**4. Realtime de-duplication**
- `PatientDetail.tsx`: remove inline `patient-prod-{id}` and `patient-appts-{id}` channels; rely solely on `useRealtimePatient`.
- `AppointmentCalendar.tsx` + `KioskCheckIn.tsx`: add date-range / clinic filter on `appointments` channel.
- `useProactiveNudge.ts`: make channel name instance-unique.

**5. Procedure → Inventory wiring (closes a real ecosystem gap)**
- On `ProcedureExecution` save: insert `inventory_transactions` (consumption) and create `entity_links` rows linking `procedure_record` → `inventory_item`. Reuse `Inventory.tsx` stock-update pattern.

**6. Kanban → domain events**
- `lib/kanban-transfer.ts moveCard()`: emit `kanban.card_moved` domain event after `logStateChange` so LifecycleTimeline reflects movement.
- Remove `as any` casts; type table names via generated `Database['public']['Tables']` keys.

**7. ProductionJobEntry goes through service**
- Route create/update through `services/production.ts` (adding `createProductionJob` if missing) so domain events are emitted consistently.

**8. URL param standardization**
- Single helper `useEditMode(searchParams)` standardizing on `?edit=1`.
- `PatientDetail.tsx`: sync `activeTab` → `?tab` via `setSearchParams({ tab }, { replace: true })`.
- `PlanEditor`: strip `?edit` on successful save (already strips on cancel).

**9. Type-safety hardening**
- `services/patients.ts`: replace `payload: any` with `Database['public']['Tables']['<table>']['Insert' | 'Update']` generics.
- `lib/media-utils.ts`: discriminated union for `data_json` shapes.

**10. Service-level error UX**
- `services/patients.ts` mutators: standardize toast-on-error inside the service; remove silent swallows in `PatientDetail` callers.
- `emit()` helpers in `production.ts` / `billing.ts`: surface failures via toast in dev; log to a single sink in prod.

## Phase 3 — P2: Polish, Dead Code, Accessibility, AI

**11. Memoization on hot lists**
- `PatientDetail.tsx`: `useMemo` for `assets` filter chains and `allFiles` derivation.
- `PatientLedger.tsx`: paginate or virtualize (`@tanstack/react-virtual`); fetch counts only for visible page.

**12. Dead code cleanup**
- Delete unrouted `InboxAll.tsx`, `InboxNext.tsx` (or add redirect routes to `/inbox?tab=...`).
- Delete unrouted `PatientPortal.tsx` (non-public variant).
- Verify `CommandCenter`, `DoctorDashboard`, `ClientDashboard`, `UserDashboard` are reached only via `RoleHome`; remove otherwise.

**13. Presets wiring**
- `preset-catalog.ts auto_invoice_on`: actually wire to `createInvoice` trigger on procedure completion (or remove the field).

**14. AI cost guardrails**
- `services/voice.ts`: add content-hash dedup before invoking transcription edge function (avoid re-billing for same audio blob).
- Audit any AI call paths that bypass `callAiCached`.

**15. Accessibility**
- `MoreDrawer` trigger: add `aria-expanded` / `aria-controls`.
- `WorkflowKanban`: keyboard-move handler (arrow keys + Enter) for cards.
- Sticky `TabsList` z-index vs `FloatingDock` on mobile (<375px).

## Verification per phase

- After each phase: build, run Vitest suite, `supabase--linter`, `security--run_security_scan`, manual smoke on Dashboard / PatientDetail / PlanEditor / Billing / Kanban / Lifecycle.
- Network panel: confirm Dashboard payload shrinks from MBs to <100KB on tenants with >500 patients.
- Console: confirm only one realtime channel per patient resource.

## Technical notes

- No schema breaking changes; only one migration if RLS on `patients` needs tightening.
- No new dependencies except `@tanstack/react-virtual` (Phase 3, optional).
- Estimated touch: ~25 files, mostly surgical; ~3 new test files.

## Out of scope (call out if you want included)

- Rewriting Dashboard into a true server-aggregated KPI RPC (bigger refactor; current plan only adds windowing + counts).
- Full virtualization of every long list beyond `PatientLedger`.
- Comprehensive a11y pass beyond the three highest-impact items above.

Approve and I'll execute Phase 1 first, report back, then proceed to Phase 2 and 3.
