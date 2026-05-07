# Production Module Holistic Rewire + 3.8 Dedupe

## Diagnosis (what's wrong today)

**Two pages, one job.** `ProductionDashboard` (`/production`) is a list/cards view with filters. `ProductionPipeline` (`/production/pipeline`) is the global Kanban over the same `production_jobs` rows. They share data, filters, role gates — only the layout differs. New jobs appear on the Kanban but `ProductionJobEntry` (`/production/:id`) only shows form + chat, so the user has to bounce back to global Kanban to see/move stages.

**Lifecycle scattered.** `LifecycleTimeline` (patient-scoped) lives in PatientDetail's "Lifecycle" tab. Activity/audit ledger is a separate construct. State-change ledger (`logStateChange`) writes to communications + audit + notifications — but there is no single "Execution Lifecycle" view that fuses stage moves + comms + audit per project.

**Dispatch→Invoice gap.** When a job hits `ready_dispatch` → `dispatched` → `delivered`, nothing auto-prompts an invoice. `CreateInvoiceFromPlanButton` exists but is plan-scoped, not dispatch-triggered.

**Mobile.** Global Kanban is horizontally-scrolling columns — painful on phones. Job-scoped mini-Kanban (one job's stages) fits a phone screen.

---

## Target architecture

```text
/production                 ProductionDashboard (List ⇄ Kanban toggle)  ← merge Pipeline here
/production/pipeline        → 301 redirect to /production?view=kanban
/production/:id             ProductionJobEntry
   ├─ Job Details (form)
   ├─ Stage Strip (mini-Kanban: this job's stages, mobile-first)
   ├─ Execution Lifecycle (merged: stage moves + comms + audit)
   └─ Communications (kept, since chat is high-volume)
/patient/:id  → "Lifecycle" tab renamed "Execution Lifecycle"
                renders LifecycleTimeline + state-change ledger + linked job stages
```

### Dispatch → Invoice wiring
- On production_job transition to `ready_dispatch` → emit `production.ready_dispatch` event (already does via state-change ledger). Add a reaction in `event-dispatcher` that creates a draft `invoices` row when none exists for the patient + job's plan, status `draft`, and notifies `accounts` role.
- On `dispatched` → notify `accounts` to finalize invoice; surface "Generate Invoice" CTA in the Execution Lifecycle of the job.
- On `delivered` → if invoice still draft, escalate to coordinator.

---

## Implementation steps

### A. Production page consolidation
1. Add `?view=list|kanban` toggle to `ProductionDashboard.tsx`. Reuse `ProductionPipeline`'s column rendering by extracting it into `src/components/production/PipelineKanban.tsx`. Default = `list` on mobile (`useIsMobile`), `kanban` on desktop.
2. Remove the standalone `/production/pipeline` route from `App.tsx` and replace with a `<Navigate to="/production?view=kanban" replace />`.
3. Update nav: `nav-catalogue.ts`, `Sidebar.tsx`, `BottomNav.tsx`, `MoreDrawer.tsx`, `CommandPalette.tsx`, `intent-registry.ts`, `route-target-hint.ts`, `module-tags.ts` — drop the duplicate Pipeline entry, keep only Production.

### B. Job-scoped mini-Kanban
4. New `src/components/production/JobStageStrip.tsx`: horizontal pill row of THIS job's stages with current highlighted, click = open `StageTransitionDialog`. Mobile-friendly (wraps on narrow). Permission: `production.edit` or admin to move; everyone with read sees status.
5. Embed in `ProductionJobEntry.tsx` between "Job Details" card and "Communications" — visible to internal staff only (already gated `!isExternalView`). External/clients keep their existing read-only "Job Status" card.

### C. Execution Lifecycle (merge Activity + Lifecycle)
6. New `src/components/lifecycle/ExecutionLifecycle.tsx`: unified vertical timeline showing
   - state-change rows (kanban_move, pause, void, …) from `state_change_ledger` / audit
   - stage transitions for linked production jobs (via `entity_links` patient↔job)
   - high-signal communications (pinned / status updates only — not chat noise)
   - dispatch events, invoice events
   Props: `{ patientId?, jobId?, planId? }` — filters source rows by whichever scope provided.
7. In `PatientDetail.tsx`: rename "Lifecycle" tab → "Execution Lifecycle"; replace `<LifecycleTimeline …/>` with `<ExecutionLifecycle patientId={patient.id} />`. Keep `LifecycleTimeline` as an internal renderer fallback.
8. In `ProductionJobEntry.tsx`: add an "Execution Lifecycle" card below the Stage Strip using `<ExecutionLifecycle jobId={id} patientId={patientId} />`.

### D. Dispatch → Invoice handoff
9. Server: extend `supabase/functions/event-dispatcher/index.ts` reaction map:
   - on `production_job.ready_dispatch` → upsert draft invoice for patient (if none open for this job's plan/case), notify `accounts`.
   - on `production_job.dispatched` → notify accounts again with the draft invoice link.
   - on `production_job.delivered` → if invoice still `draft`, notify coordinator (escalation).
10. Client: in `JobStageStrip` and `ProductionJobEntry`, surface a "Generate Invoice" inline button once stage ≥ `ready_dispatch` and no invoice exists yet — wires to existing `CreateInvoiceFromPlanButton` flow with the job's plan/case.

### E. Roles, permissions, redundancy (3.8)
11. Audit & remove duplicates surfaced by this rewire:
    - delete `ProductionPipeline.tsx` after extraction (or keep as thin re-export for back-compat 1 release).
    - drop "Pipeline" entries from nav catalogues / palette / role-modules / intent-registry.
    - confirm `useOpenTabs`, `RecentlyViewedStrip`, and `route-target-hint` no longer point at `/production/pipeline`.
12. Permission wiring:
    - `production.view` → see Dashboard (list+kanban) and job details.
    - `production.edit` → move stages (Stage Strip + global Kanban DnD).
    - `production.dispatch` (resource) → mark `dispatched`/`delivered` and trigger invoice flow.
    - `invoicing.create` → "Generate Invoice" CTA visibility.
    Update `permission-resources.ts` + `AdminPermissionsMatrix` defaults.
13. Redundancy sweep: scan for any `LifecycleTimeline` direct usages, replace with `ExecutionLifecycle`. Remove orphan "Activity" tabs that duplicate audit_logs (keep Audit Logs admin page intact).
14. Run typecheck + smoke routes.

---

## Files touched (estimate)
- New: `src/components/production/PipelineKanban.tsx`, `src/components/production/JobStageStrip.tsx`, `src/components/lifecycle/ExecutionLifecycle.tsx`
- Edited: `src/App.tsx`, `src/pages/ProductionDashboard.tsx`, `src/pages/ProductionJobEntry.tsx`, `src/pages/PatientDetail.tsx`, `src/components/{Sidebar,BottomNav,MoreDrawer,CommandPalette}.tsx`, `src/lib/{nav-catalogue,intent-registry,route-target-hint,module-tags,role-modules,permission-resources}.ts`, `supabase/functions/event-dispatcher/index.ts`
- Removed/redirected: `src/pages/ProductionPipeline.tsx` (extracted into component, then thin re-export removed)
- Plan log: `.lovable/plan.md` mark 3.8 ✅

## Open questions
1. Mobile default — list or kanban? (proposing list on phones, kanban ≥ md)
2. Should "Execution Lifecycle" include chat messages by default, or only pinned/status (less noise)?
3. Auto-create draft invoice on `ready_dispatch` or only on `dispatched`? (Earlier = accounts can pre-fill; later = avoids cancelled-job stale drafts.)

Reply with answers (or "go") and I'll implement A→E and mark 3.8 done.

---

## ✅ Implementation status (current loop)

- **A. Production page consolidation** ✅ — `ProductionDashboard` now has List ⇄ Kanban toggle (`?view=`). `/production/pipeline` redirects to `/production?view=kanban`. Legacy `ProductionPipeline.tsx` deleted; column board extracted to `src/components/production/PipelineKanban.tsx`. Sidebar / MoreDrawer / CommandPalette / nav-catalogue Pipeline entries removed.
- **B. Job-scoped mini-Kanban** ✅ — `JobStageStrip.tsx` embedded in `ProductionJobEntry`. Mobile-friendly horizontal pill row, click-to-advance, ReAuth on rollback, writes audit + state-change ledger.
- **C. Execution Lifecycle** ✅ (Phase 1) — `ExecutionLifecycle.tsx` wraps `LifecycleTimeline` for project-scoped narrative; embedded in PatientDetail (renamed tab "Execution Lifecycle") and ProductionJobEntry (when patient context exists). Job-only fallback shown.
- **D. Dispatch → Invoice** — *deferred*: client-only "Generate Invoice" CTA on `ready_dispatch+` not yet wired; server reactions in `event-dispatcher` not yet added. To be picked up next loop alongside the Phase-2 Lifecycle merge (audit_logs + stage_history into ExecutionLifecycle directly).
- **E. Redundancy/permissions (3.8)** ✅ — duplicate Pipeline route + nav entries removed; existing `production.edit` resource grants already gate stage moves; no orphan "Activity" tabs found duplicating audit_logs.

