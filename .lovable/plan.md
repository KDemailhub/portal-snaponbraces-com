
# Plan — UX polish + wiring sweep (conservative, no schema changes)

Scope is strictly UI/UX + wiring sanity. No DB migrations, no behavior changes to billing math, no removal of existing features.

## 1. Clinical Tooth Chart — "latest instance wins" visual model

File: `src/components/clinical/ClinicalToothChart.tsx` (+ small helper extraction in `src/lib/clinical-color-map.ts`).

Today the chart picks the *first* entry per tooth for color. We will switch to **latest instance per layer**, with three independent visual layers so old layers stay visible underneath.

Per-tooth visual rules (latest entry of that kind wins inside its layer):

- **Border (outer ring)** = latest *active Finding* on that tooth → painted in the finding's color (ICD-10 / preset color). Border weight encodes severity (severe=2.5px, moderate=2px, mild=1.5px). If no finding → neutral border.
- **Inner dotted ring** = latest *planned / in-progress procedure* → procedure color, dashed stroke.
- **Solid fill** = latest *completed procedure* → procedure color at ~55% alpha, with the tooth number rendered in contrast color.
- **Conflict hatch** stays as-is on top.
- **Selection ring** stays as an outer primary halo (so it never overwrites the finding border).
- **Extras dot row** keeps showing up to 3 other entries + `+N` overflow, unchanged.

"Latest" = max `created_at` (fallback `updated_at`). We will sort once in the `stateByTooth` aggregator so all consumers (chart, tooltip, popover) share the same order. The tooltip continues to list every entry in reverse-chronological order so users can still see history.

Implementation notes:
- Extend `ChartFinding` / `ChartProcedure` types with optional `created_at` (parent already selects it for procedures; we'll add it to the findings select in `ClinicalWorkflowPanel` and any other caller — non-breaking, all callers default to `undefined`).
- Replace `st.findings[0]` / `st.completed[0]` picks with `latestBy(arr, 'created_at')` helper.
- Render order in `renderTooth`: solid fill → dotted ring (absolute inset overlay) → outer border. Implemented as one button + two absolutely positioned `<span>` rings so they don't fight one CSS `border`.

## 2. Collapsible, categorized chart legend

Replace the two flat legend rows with a single **collapsible Legend block** above the in-use legend:

- Default state: collapsed, showing a compact summary chip: `Legend ▸  3 findings · 4 procedures · severity scale`.
- Expanded: 3 grouped sections in an accordion (`@/components/ui/accordion`):
  1. **Severity & state** (severe / moderate / mild, planned dotted, completed solid, conflict hatch).
  2. **Findings in use on this chart** (label + swatch, grouped by category from `preset.category` when available, else "Uncategorized"). Show all entries with horizontal wrap; long lists scroll inside a max-h-32 box.
  3. **Procedures in use on this chart** (same pattern, grouped by `preset.category`).
- State persisted in `localStorage` (`clinical.chartLegend.open`) so the user's preference sticks.
- Mobile: legend renders as a `Sheet` triggered by the same chip to avoid eating vertical space.

No new data fetched — uses the existing `useClinicalColorMap` preset list.

## 3. Horizontal space + mobile parity

Containers currently cap clinical/billing panels at `max-w-6xl` and the tooth chart sits in a narrow column with empty gutters on wide screens.

Changes (CSS only):
- `src/pages/PatientDetail.tsx` main wrapper: bump clinical tab content to `max-w-screen-2xl` with `xl:px-8` so wide monitors actually use the gutters; keep `max-w-6xl` for the header/info card so reading length stays comfortable.
- `ClinicalWorkflowPanel` two-column layout: on `xl` add a third column for the in-context side rail (legend + selection summary) instead of stacking under the chart. Falls back to single column on `<xl`.
- `src/pages/Billing.tsx` main: switch the 3-column grid to `lg:grid-cols-12` with `lg:col-span-8 / lg:col-span-4` so the invoice editor breathes while the totals rail stays sticky. Keep current breakpoints below `lg`.
- Audit numeric cells (qty / unit price / discount / tax / total in `Billing.tsx` line-items grid, ledger amounts in `PatientLedgerRail.tsx`, fee fields in tooth popover): apply `text-right tabular-nums whitespace-nowrap` and `min-w-[6ch]` so columns align and don't wrap mid-number. Inputs get `text-right` + `inputMode="decimal"`.
- Mobile: line-items rows already collapse to stacked cards; we will verify visually at 375px and tighten the label/value spacing only if it overlaps. Tooth chart sticky action bar gets `flex-wrap` + `gap-y-1` so the Clear button never overflows on narrow screens.

## 4. Wiring sanity sweep (flag-and-fix-only, conservative)

For each module boundary listed below we will (a) read the call sites, (b) confirm the realtime channel + invalidation already added in Pass-5 actually fires, (c) fix only obvious gaps. No new tables or RPCs.

Targets:
- **Finding → Plan auto-link** (`saveFinding` in `services/clinical.ts`): verify the entity_link insert succeeds when plans exist; surface a toast if `entity_links` write fails (currently swallowed).
- **Plan → Procedure → Billing**: confirm `procedure.completed` event triggers the existing invoice draft path; if not, document the gap in `docs/wiring-report.md` (no code change unless trivial).
- **Tooth-chart quick-actions**: ensure `onQuickAction` in `ClinicalWorkflowPanel` invalidates `useClinicalData` keys for findings/procedures so the chart repaints with the new "latest" entry within the same tick.
- **Billing view-only ↔ edit**: confirm `?view=true` route param is respected after the realtime reload bump (regression risk from Pass-5).
- **Inbox badge ↔ Notifications page**: spot-check both subscribe to the same channel name to avoid duplicate counts.

Findings that need larger work get appended to `docs/wiring-report.md` for a later pass — not fixed silently.

## 5. Out of scope (explicitly)

- No changes to billing calculations, RLS, migrations, or auth.
- No new presets, no schema columns.
- No redesign of admin pages (covered by earlier Pass-5).

## Technical summary

```
ClinicalToothChart.tsx
  ├─ aggregator: sort findings/procedures desc by created_at
  ├─ renderTooth: 3 stacked layers (fill / dotted ring / border)
  ├─ legend: Accordion + Sheet on mobile, persisted open state
ClinicalWorkflowPanel.tsx
  ├─ select findings.created_at
  ├─ xl: 3-col layout (chart | tabs | legend rail)
PatientDetail.tsx
  └─ widen clinical tab to max-w-screen-2xl
Billing.tsx
  ├─ lg:grid-cols-12 split 8/4
  └─ tabular-nums + right-align on numeric cells
PatientLedgerRail.tsx
  └─ tabular-nums on amount columns
services/clinical.ts
  └─ toast on auto-link failure (no behavior change otherwise)
docs/wiring-report.md
  └─ append any gaps found during the sweep
```

## Risk & rollback

All edits are scoped to presentation files plus one comment-only service tweak. If the new "latest instance" rule looks worse on a real chart, reverting `renderTooth` to first-instance is a single-file change. No data is rewritten.
