

## Round 5 — Chart parity, qty sync, view-mode parity, layout cleanup

### Direct answers

**1. Chart not consistent with Clinical module**
The case-request chart still uses the curved SVG `PalmerToothPicker`. The Clinical Workflow chart (image-3) uses **flat rectangular tooth buttons in two rows split by quadrant**, with molars on a centered second row, midline divider, deciduous toggle. We'll extract the Clinical chart geometry into a new shared `PalmerToothGrid` component and use it both in `ClinicalWorkflowPanel` (via a thin adapter so behaviour is unchanged) **and** in `ParameterChart` for case submission. Same look, same numbers, same midline divider, same deciduous toggle.

**2. Crown / Bridge qty not auto-updating**
Confirmed bug. The unified `toothParamMap` lives on `CaseSubmission`; per-item `item.toothSelection` is only synced to the items at *submit* time. The `useEffect` in `CaseItemEditor` watches `item.toothSelection.length`, but that array stays empty during editing → qty never updates for `units_follow_teeth=true` services. **Fix:** in `CaseSubmission`, derive each item's `toothSelection` reactively from `toothParamMap` and patch it back to the items array whenever the map changes. Crown shows qty 4 the moment you tag 4 teeth.

**3. Plan presets already linked — no missing wiring.**
Verified in DB: every `request_type` carries a sensible `plan_preset_id` (Crowns → Restorative, Aligners → Orthodontic, Surgical Guide → Surgical, etc.). What we'll improve is **layout** to avoid long scrolls.

**4. Submitted case view missing details + admin can't edit**
Verified gaps:
- The view doesn't render the `case_request_items` rows (per-service params, teeth, notes, qty, rate) — it only renders raw `dynamic_data`, which no longer holds them.
- No "Edit" affordance for admins.
- History records exist but item-level changes aren't logged consistently across modules.

We'll render a proper **Services & Parameters** card grouped per item (name, code, qty/rate, arch, teeth chips, parameter table, notes), add an admin **Edit** button that flips the page to edit-mode (clears `isViewMode`), and ensure every save/edit/status/convert action writes both an `audit_logs` entry (via `logAction`) and a `case_requests.history` event. Same audit hook is already used elsewhere — we'll plug the missing call sites.

---

### What we'll build

#### A. Shared flat Palmer grid (`PalmerToothGrid.tsx`)
New component matching the Clinical chart exactly:
```text
 18 17 16 15 14  | 13 12 11   21 22 23  | 24 25 26 27 28
                   (centered molar row collapsed for mobile)
 ─────────────── midline divider ───────────────
 48 47 46 45 44  | 43 42 41   31 32 33  | 34 35 36 37 38
```
- Buttons use the same `getToothColor` semantic states (selected / finding / in-progress / completed / assigned).
- Mobile: each tooth ≥28px hit-area, rows wrap into right-quadrant / left-quadrant on widths <420px (matches image-3 right card).
- Props: `selected`, `onChange(set)`, `assignedTeeth?: Map`, `showDeciduous?`, `legend?`.

`ParameterChart` swaps `<PalmerToothPicker>` for `<PalmerToothGrid>` and keeps the per-service "For service" + "Mark as" toolbars on top.

`ClinicalWorkflowPanel` keeps its existing markup; we just refactor the inline `renderToothRow` into the same `PalmerToothGrid` so both pages stay in lock-step.

#### B. Live qty sync
In `CaseSubmission`:
```ts
useEffect(() => {
  const teethByItem = new Map<string, string[]>();
  Object.entries(toothParamMap).forEach(([t, tags]) =>
    tags.forEach(tg => teethByItem.set(tg.itemId, [...(teethByItem.get(tg.itemId) || []), t])));
  setItems(prev => prev.map(it => {
    const teeth = teethByItem.get(it.id) || [];
    return arraysEqual(teeth, it.toothSelection) ? it : { ...it, toothSelection: teeth };
  }));
}, [toothParamMap]);
```
With this in place, the existing `CaseItemEditor` effect that watches `item.toothSelection.length` already does the right thing for Crown/Bridge/Veneer/Implant (sets qty = teeth count), and Aligners stays at arch_count because its `units_follow_teeth=false`.

Manual override: if user types qty manually after auto-sync, we set a transient `qtyLocked: true` flag on the item and skip auto-sync until the user clicks a small "↺ Sync to chart" link in the header badge.

#### C. Submitted-case view parity
Add a new **Services & Parameters** card rendered above "Additional Details":
- One sub-card per `case_request_items` row.
- Header: index, name, code badge, qty + unit + line total, arch chip.
- Body: tagged teeth shown as small Palmer chips (read-only) using the same `PalmerToothGrid` in compact mode with assigned colour per param.
- Parameter table grouped by tab (Clinical, Technical, …).
- Notes block.
- Attachment count.

Admin actions block (top-right of the case detail header) gains:
- **Edit** button → sets `isViewMode=false` so the form reopens with all current data.
- **Adjust** dropdown → quick status changes (already there) + Edit + Re-convert (idempotent skip on already-converted).
- All three write to `audit_logs` via `logAction` and append to `case_requests.history`.

#### D. Layout cleanup (no long scrolls)
- Move the right-rail OrderSummaryRail into a sticky right column (`lg:sticky lg:top-20`) so it stays visible while scrolling.
- Collapse "Add Services + Tooth Chart + Items list" into a single Card with three sections separated by thin dividers; chart auto-collapses on mobile with a "Show chart" toggle.
- Submitted-case view gains tabs: **Overview / Services / Attachments / History** to keep the page short and quick to scan.

#### E. Mobile header overlap (final pass)
- `RoleSwitcher` and `ThemeToggle` move into a single `⋯ More` `Popover` under `sm:`.
- Email hidden under `lg:` (already `md:`).
- Title `truncate max-w-[40vw]` on mobile.
- Quick-search popover `w-[calc(100vw-1rem)] sm:w-80`.

#### F. Audit log coverage (cross-application)
Audit sweep — add `logAction` calls (where missing) for:
- Case request create / update / submit / discard / restore
- Case → project conversion
- Phase create / status change (already partial)
- Plan publish / approve / reject
- Invoice draft create on plan approval
- Tooth-tag bulk apply on case submission (single summary entry per save)
- Admin edit of submitted case (new)
- Status changes on case via admin actions (already partial — make consistent)
Each entry uses the standard shape `{ action, target_type, target_id, target_name, details }` and shows up under Settings → Audit Logs.

#### G. Cross-module relational nav (touch-ups)
- From submitted-case Service sub-card → "View phase" link if already converted (uses `case_request_item_id` on phases).
- From phase detail tooltip (added earlier) → "View source request item" deep link back.
- From invoice line → opens parent case_request_item → opens case (already in scope, wire the missing button).

---

### Implementation batches

**Batch 1 — Shared flat tooth grid**
- New `src/components/PalmerToothGrid.tsx` matching Clinical layout (image-3).
- Refactor `ClinicalWorkflowPanel.renderToothRow` to use it.
- Swap `PalmerToothPicker` for `PalmerToothGrid` inside `ParameterChart`.
- Keep `PalmerToothPicker` for legacy ToothChartSelector (used in Quick Capture etc.) — no breakage.

**Batch 2 — Live qty sync**
- Add `toothParamMap → items.toothSelection` reflector effect in `CaseSubmission`.
- Add manual-edit lock + "↺ Sync" button in `CaseItemEditor` header.

**Batch 3 — Submitted-case parity**
- Load `case_request_items` for the case in view-mode.
- New `<SubmittedItemsCard items={…} />` rendering Services & Parameters.
- Admin **Edit** button toggles `isViewMode=false`.
- Tabs: Overview / Services / Attachments / History.

**Batch 4 — Layout + mobile polish**
- Sticky right-rail.
- Header `⋯ More` popover for sub-`sm:` viewports.
- Submitted-case tabbed layout.

**Batch 5 — Audit + relational nav sweep**
- Add missing `logAction` calls across CaseSubmission, Plan publish/approve, Phase status, Invoice draft creation, Status changes.
- Add "View phase" / "View source item" reciprocal links.

### Risks
| Risk | Mitigation |
|---|---|
| Refactoring Clinical chart could break tooltips | Keep its tooltip rendering inline as a `slot` prop on the new grid; behavior unchanged |
| Reflecting tooth tags into items array could cause autosave thrash | `arraysEqual` guard skips no-op updates |
| Manual qty edit gets overridden by sync | `qtyLocked` flag persists until user clicks "↺ Sync" |
| Submitted-case items not present for old cases (pre-`case_request_items`) | Fallback reader shows a small "Legacy case — open in editor to view" hint with the Edit button |

### Verification
- Open a new Case Request → add Crown → tag 4 teeth on flat grid → header badge shows `qty 4` and right-rail line jumps to `4 × rate` immediately.
- Add Aligners → tag teeth on chart → qty stays at arch_count (1 or 2) regardless of tag count.
- Switch active service Crown→Aligners on chart → only Aligners' tags shown; "Show other services" reveals Crown's faded.
- Submit case → open Submitted Cases → click case → see Services & Parameters card with each item's teeth, parameters, notes, qty/rate/total. Admin sees Edit button; clicking flips to editor with all data preserved.
- Mobile 390px: header has no overlap, `⋯ More` opens role/theme; chart fits without horizontal scroll; right-rail collapses to bottom-sheet trigger.
- After conversion, Phase tile tooltip lists tagged teeth + params; "View source item" deep-link opens the case scrolled to that service.
- Audit Logs page shows entries for create / submit / status change / edit / convert / plan publish / invoice creation.

