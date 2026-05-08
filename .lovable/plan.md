# Plan — Production cleanup + Patient tab consolidation

## Problems (from screenshots + ask)

1. Global `/production` shows a **Pipeline Stages** grid and an empty **Pipeline Board** even when there are no jobs in those stages, with a click-target on the stage tiles that "switches to Kanban filtered by that stage" but **doesn't actually pass the stage filter** — looks broken/useless.
2. Pipeline Board renders empty columns regardless — the user reads it as redundant.
3. In `/patient/:id` → Production tab, jobs are rendered as click-through cards with the literal text "Production Job" prefixed, forcing navigation away to view details/ledger.
4. Patient page has **three overlapping tabs**: `Timeline` (audit log), `Execution Lifecycle` (cross-module event bus), `Execution` (clinical KPIs). Confusing and cluttered.

## Fix

### A. Global `/production` page (`src/pages/ProductionDashboard.tsx`)

- **Remove** the standalone *Pipeline Stages* card. Its counts already appear on each Kanban column header.
- Make the **List ⇄ Kanban toggle** the single source of truth. Default to List on mobile, Kanban on desktop (current code defaults to List always — fix).
- When user picks Kanban, render `PipelineKanban` directly (no wrapper card with a redundant "Pipeline Board" title — the column headers already explain it).
- Wire the (now removed) stage tiles' filter intent into the existing `?stage=` query param so clicking a Kanban column header could optionally filter list view — but in this iteration we simply drop the broken tiles to remove redundancy.
- Keep stat cards (Active / Overdue / Urgent / Completed today) — they are useful and not redundant.

### B. Patient → Production tab (`ProductionJobsTab` inside `src/pages/PatientDetail.tsx`)

Replace click-through cards with an **expandable accordion list** (Radix `Accordion` already in repo via shadcn):

- Header row per job (descending by `created_at`): **Job type (large, e.g. "Splint")** + status pill + `display_id` (small muted) + ship date. No "Production Job" literal.
- Expanding a row reveals inline:
  - `JobStageStrip` (already mobile-first) so users advance/rollback stages in place.
  - Mini job ledger: last 10 entries from `production_stages` + state-change events for this job (re-use `ExecutionLifecycle` filtered by `jobId`).
  - "Open full job" link (only when user wants the dedicated page — not forced).
- Toolbar: **Collapse all** button + **New Job** button. Track expansion state in component (`Set<string>`).
- Mobile: rows stack; chevron on the right; horizontal `JobStageStrip` already scrolls.

### C. Merge Timeline / Execution Lifecycle / Execution tabs

Collapse the three separate tabs into one tab labelled **"Lifecycle"** with internal horizontal sub-tabs:

```text
[ Lifecycle ▼ ]
   ├─ Events     ← was "Execution Lifecycle" (ExecutionLifecycle component)
   ├─ Activity   ← was "Timeline" (audit-log feed)
   └─ Clinical   ← was "Execution" (ClinicalExecutionDashboard)
```

- Default sub-tab: Events (richest, cross-module).
- Use the existing inline `Tabs` pattern already present in the workbench section.
- Remove the three top-level `TabsTrigger`s (`timeline`, `lifecycle`, `execution`) and add a single `lifecycle` trigger.
- Preserve deep-link compatibility: if URL `?tab=timeline|execution`, redirect to `?tab=lifecycle&sub=activity|clinical`.

### D. Wiring & guardrails

- `ProductionJobsTab` → reuse `JobStageStrip` and `ExecutionLifecycle` (no new components needed for the inline ledger).
- Permissions unchanged: `JobStageStrip` already gates stage moves on `production.edit` / admin / full module access; ledger is read-only.
- Realtime: `ProductionJobsTab` adds a small `production_jobs` channel filter on `patient_id=eq.{id}` to refresh the list when stages change elsewhere.
- Mobile: accordion + horizontal stage strip + sub-tabs all already mobile-tested patterns.
- No new routes, no new tables, no role changes. Removes redundancy without breaking deep-links.
- Update `.lovable/plan.md` 3.8 / 3.9 notes.

## Files

**Edit**
- `src/pages/ProductionDashboard.tsx` — remove Pipeline Stages card + Pipeline Board wrapper; fix mobile-default; embed Kanban without redundant title.
- `src/pages/PatientDetail.tsx` — rewrite `ProductionJobsTab` to accordion w/ inline ledger + collapse-all; merge `timeline`/`lifecycle`/`execution` triggers + content into a single `lifecycle` tab with sub-tabs; add legacy ?tab redirect.

**No new files, no deletions.**

## Open question

Should the merged tab keep the friendly name **"Lifecycle"** (shorter) or **"Execution Lifecycle"** (current)? Defaulting to **"Lifecycle"** for the trigger (sub-tabs already qualify the content). Reply if you'd prefer otherwise; otherwise I proceed.

After approval I'll implement, then continue to **3.9 (Bugs)** as previously queued.
