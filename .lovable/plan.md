
# Plan — Mobile-first overhaul + finish 3.9–3.x

## Context

You confirmed the clinical refactor is good but flagged one critical UX gap: on mobile the Findings / Plans / Execution drawer **covers the dental chart**, so users can't pick teeth while the drawer is open. You also want a wider mobile cleanup (icon-only chips, slide-over for non-critical info) and a review of remaining plan items.

---

## Part 1 — Pin the dental chart on mobile (highest priority)

**Problem.** `ClinicalWorkflowPanel` opens the workflow `Sheet` from `bottom` at `h-[88vh]` on mobile → chart is hidden → tooth selection (the whole point) breaks.

**Fix.** Convert the mobile workflow surface from a covering Sheet into a **non-modal bottom sheet** that leaves the dental chart visible and tappable above it.

- Replace `Sheet` (modal, full-cover) with a custom **resizable bottom panel**: 40 / 60 / 88 vh snap points, drag handle on top edge, never modal — chart above stays interactive and `selectedTeeth` continues to sync live into Findings/Plans/Execution.
- Default snap: **40 vh** when opened (chart fully visible). User drags up for full editing.
- Backdrop: none (chart must remain clickable). Only a thin shadow line at the top of the panel.
- Desktop unchanged (right-side Sheet at 50% width is fine since chart sits to the left).
- Add a "Chart" mini-toggle inside the panel header to snap back to 40 vh quickly.

Files: `src/components/clinical/ClinicalWorkflowPanel.tsx` (replace Sheet on mobile with new `BottomDockPanel`), new `src/components/ui/bottom-dock-panel.tsx` (lightweight, no Radix dialog — just a fixed-positioned panel with drag handle).

---

## Part 2 — Mobile-first design system pass

Apply consistently across modules:

1. **Icon-only chip buttons under 768px**
   - Header action buttons (New, Filter, Export, Search, Refresh) → render icon-only on `<md`, with `aria-label` + tooltip; full label returns on `≥md`.
   - Components touched (highest traffic): `PatientDetail` toolbar, `ProductionDashboard`, `BillingList`, `CRMHub`, `Inventory`, `GlobalKanban`, `Inbox*`.

2. **Move non-critical panels to slide-over rails**
   - Standardize on the existing `SideRailDrawer` for: filters, secondary metadata (audit/notes/related), bulk actions, vendor-side data.
   - On mobile rails open from bottom (40 vh default snap, same component as Part 1); on desktop rails open from right.

3. **Compact tab triggers**
   - Replace text-only tabs with `icon + short label` (label hidden under 380px).
   - Targets: `PatientDetail` (10 tabs already heavy), `ProductionDashboard`, `Settings`, `CRMHub`, `Analytics`.

4. **Sticky context bars on scroll**
   - On long pages (`PatientDetail`, `WorkOrderDetail`, `JourneyView`), pin patient/job header on scroll so identity + key actions remain reachable. Use `position: sticky; top: 0` with backdrop blur.

5. **FAB consolidation**
   - One module-level FAB on mobile (e.g. "+ New" or contextual primary action). Today multiple components add their own floating buttons; consolidate via `useFabRegistry()` hook so only the most relevant one shows.

6. **Touch targets ≥ 44px** swept across the app — quick audit using grep for `h-7`, `h-6`, `text-[8px]` in interactive elements; promote to `h-10` on mobile only.

---

## Part 3 — Review of remaining `.lovable/plan.md` items

Current plan file ends at step 3.8 (Production cleanup + Patient tab consolidation, **done**). Step **3.9 (Bugs)** is the only queued item, and it was left unspecific.

Proposed scope for 3.9 + new 3.10–3.12 derived from this conversation:

- **3.9 — Bug sweep**: PatientDetail tab redirect edge cases, accordion realtime cleanup on unmount, lens (Find) icon wired to GlobalSearch, Pipeline-Stages dead-link removal verification, console error sweep.
- **3.10 — Mobile-first pass** (this plan, parts 1 + 2).
- **3.11 — Computer-mode polish**: 12-col grid for `PatientDetail` workbench (chart + ledger + workflow visible side-by-side at ≥xl), keyboard shortcuts panel, denser typography option.
- **3.12 — Cross-module wiring audit**: ensure every "project" surface (Production / Billing / Clinical / Dispatch / CRM) shares the same chart-of-truth IDs, no duplicate fetchers, single realtime channel per `patient_id`.

---

## Status

- ✅ Part 1 (chart pin) — `BottomDockPanel` + `ClinicalWorkflowPanel` rewire shipped.
- ✅ Compact tabs (PatientDetail, Analytics, CRMHub, Settings).
- ✅ Sticky context bar — WorkOrderDetail header `sticky top-14`.
- ✅ 3.9 sweep — Pipeline-Stages dead route, lens icon to Quick Nav.
- ✅ Mobile icon-only chips — BillingList "New Invoice"; Inventory "Use/Restock/Add Item".
- ✅ 3.11 desktop polish — `ClinicalWorkflowPanel` now renders a 12-col workbench at xl: chart + ledger left (col-8), Findings/Plans/Execution right (col-4, sticky, always visible). Sheet trigger hidden at xl. Below xl: existing Sheet (desktop) / BottomDock (mobile) flow unchanged. SubTabs mounts only one instance per breakpoint via `hidden xl:flex` / `xl:hidden`.

## Next up

- FAB consolidation via `useFabRegistry()` (existing FABs are already non-overlapping; defer unless conflicts appear).
- 3.12 cross-module wiring audit.


