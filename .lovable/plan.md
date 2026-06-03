## Approved direction

**Grouping:** procedure-level (group by `source_ref_id`).  
**Lifecycle:** merge Events + Activity into one **Timeline** with filter chips; keep Pathway + Snapshot.  
**Audit depth:** full app sweep — verify wiring across every interconnected module + settings.

---

## What I'll build

### 1. Reconciliation Ledger — collapse same-entity events
Component: `src/components/PatientNotesLedger.tsx`

- Group rows where `source_ref_id` matches into one card with an **inner timeline**.
- Solo rows (no grouping): `manual`, `voice`, `ai-voice`, or any row missing `source_ref_id`.
- Group card layout:
  - Header: source badge + entity label (from latest row's body) + tooth chips shown **once** + latest-status badge + `N events` count.
  - Collapsible body: vertical timeline of all events, newest-first, with timestamp + author per dot. Collapsed by default showing the latest event only.
- Counts in filter chips reflect *cards* not raw rows (e.g. "Procedures (1, 4 events)").
- Same component drives the embedded chart-side ledger and the full ledger page — fix once, both surfaces benefit.

### 2. Lifecycle tab restructure
Files: `src/pages/PatientDetail.tsx`, `src/components/LifecycleTimeline.tsx`, `src/components/clinical/ClinicalExecutionDashboard.tsx`

- Sub-tabs become **`Timeline / Snapshot`** (drop Events + Activity + Clinical).
- **Timeline** = `LifecycleTimeline` extended to merge `audit_logs` alongside `domain_events`, with filter chips `All · System events · User actions · Clinical`.
- **Snapshot** = existing `ClinicalExecutionDashboard` with the "Care Pathway" card **renamed to "Pathway"** (stage strip at top) followed by SLA gauge, aligner progress, findings heatmap.

### 3. Application-wide consistency sweep
Read-only audit + targeted fixes. Scope and deliverables:

- **Duplicate ledger/timeline surfaces** — grep for any inline activity lists outside `PatientNotesLedger` / `LifecycleTimeline`; replace with the shared component or document why they differ.
- **Auto-note emitters** — verify each clinical write (`saveFinding`, `createProcedureRecord`, `updateProcedureStatus`, plan auto-complete, invoice/receipt triggers) writes at most one `patient_notes` row per state-change. Fix any double-emission.
- **Realtime wiring** — confirm `useRealtimePatient` covers all tables consumed by the new grouped ledger + merged timeline.
- **Settings cross-links** — verify Presets (colors), Permissions matrix, Notification settings all reflect the same naming and reach the right surfaces.
- **Naming** — "Care Pathway" → "Pathway"; ensure UI strings use "Project" (per project memory) instead of "Case" in touched files.
- **Production-readiness gates** — run `supabase--linter`, `security--run_security_scan`, `scripts/lint-project-surfaces.mjs`, `scripts/lint-uncapped-queries.mjs`, `scripts/lint-notification-coverage.mjs`, and the vitest suite. Fix trivial issues; report the rest.

No DB migrations. No new edge functions. No new dependencies.

---

## Files I expect to touch
- `src/components/PatientNotesLedger.tsx` (grouping + inner timeline)
- `src/components/LifecycleTimeline.tsx` (merge audit_logs + filter chips)
- `src/pages/PatientDetail.tsx` (Lifecycle sub-tabs collapse to Timeline/Snapshot)
- `src/components/clinical/ClinicalExecutionDashboard.tsx` ("Pathway" rename)
- `src/services/clinical.ts` *(only if I find a double-emit during the sweep)*
- Audit/sweep findings reported back in chat; any small fixes inline.