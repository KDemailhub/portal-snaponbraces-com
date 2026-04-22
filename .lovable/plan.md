

## Fix navigation, group captures by event, unify Palmer chart, clean errors

This is a focused fix-pass. Five concrete changes, no scope creep.

---

### 1. Fix runtime error: `cannot add postgres_changes callbacks after subscribe()`

`useQuickCaptures` chains two `.on()` calls onto a channel that may already be in `subscribed` state on re-render. The crash blocks the inbox / sidebar badge.

**Fix:** in `src/hooks/useQuickCaptures.ts`, build the channel + chain both `.on()` calls *before* `.subscribe()`, and gate creation behind a stable `useRef` so it doesn't re-subscribe on every render.

```ts
useEffect(() => {
  if (!user) return;
  const ch = supabase.channel(`qc:${user.id}`);
  ch.on('postgres_changes', { event:'*', schema:'public', table:'quick_captures' }, …)
    .on('postgres_changes', { event:'*', schema:'public', table:'quick_capture_attachments' }, …)
    .subscribe();
  return () => { supabase.removeChannel(ch); };
}, [user?.id, qc]);
```

---

### 2. Restore Patients grid on `/` (Dashboard) when clicking "Patients" / "Projects"

Today `/` lands on `CommandHub`. The rich grid with filters, group-by, doctor/clinic/lab chips, archive toggle, expandable phases lives at `/dashboard` (`Dashboard.tsx`) but neither the sidebar "Projects" link nor the BottomNav surface it as the default.

**Fix:**
- Sidebar "Projects" row currently links to `/` → change to `/dashboard`.
- BottomNav primary "Patients" tab → `/dashboard`.
- `MoreDrawer` "Patients" → `/dashboard`.
- `CommandHub` stays accessible via the FloatingDock + `/command` route + sidebar "Command Center".
- Result: clicking Patients / Projects anywhere shows the **full grid + list view with all details and links** that existed pre-remix.

Files: `src/components/Sidebar.tsx` (line 310 `to="/"` → `to="/dashboard"`), `src/components/BottomNav.tsx`, `src/components/MoreDrawer.tsx`.

---

### 3. Group Quick Captures into one event

Today every "Save" creates one `quick_captures` row + N attachments. The user wants **one event row per save session** so the inbox lists by event in descending date/time, with optional event name.

**Schema (new migration):**
- Add nullable `event_name TEXT` and `event_group_id UUID DEFAULT gen_random_uuid()` columns to `quick_captures`.
- Index on `(user_id, created_at DESC)` already covers ordering.

**UI:**
- `QuickCaptureSheet`: add an optional "Event name" input above the note. If blank, default to `Capture · {DD/MM/YYYY HH:mm}`. One save → one row (current behavior preserved); the event_name is now stored on it.
- `Inbox` "Pending" tab: group cards under collapsible event headers (event_name + timestamp), descending by `created_at`. "Attached" tab gets the same grouping.
- Bulk-select within an event header (header checkbox = select all in event), plus existing per-card checkbox. The existing `AttachToDialog` already supports multiple captures → reused as-is.

Files: new migration; `src/hooks/useQuickCaptures.ts` (insert payload + type); `src/components/quick-capture/QuickCaptureSheet.tsx` (event name field); `src/pages/Inbox.tsx` (group rendering); `src/pages/InboxAll.tsx` (same).

---

### 4. Add "Add to Finding / Plan / Procedure / Case Request" to the Tooth Chart

`ToothChartSelector` today only lets you build local "selections". When invoked from quick capture or anywhere else, the user wants **one click → push selected teeth into one of: Clinical Finding, Treatment Plan section, Procedure execution, or Case Request work-order tooth field**.

**Fix:** add an optional `<ToothChartSelector ... onAttachTo={(target, teeth) => …} />` prop. When present, render a small "Add to…" dropdown below the selection table with the four targets. Each target opens the existing `AttachToDialog` pre-seeded with the teeth array. (No new dialog — reuses Pass 4 work.)

Where wired:
- `QuickCaptureSheet` (when teeth are added)
- `ClinicalWorkflowPanel` chart (already has finding shortcut; extend to plan/procedure/case-request)
- `CaseSubmission` work-order tooth fields (mirror)

Files: `src/components/ToothChartSelector.tsx`, `src/components/quick-capture/QuickCaptureSheet.tsx`, `src/components/ClinicalWorkflowPanel.tsx`, `src/components/quick-capture/AttachToDialog.tsx` (accept ad-hoc `{ teeth, body_text }` payload, not just a capture row).

---

### 5. Unify Palmer chart between Case Submission and Clinical module

Case Submission renders teeth via `ToothChartSelector` (circular SVG arches with permanent + deciduous). Clinical IPR/plan modules use `PalmerArchDiagram` and `IPRQuadrantDiagram` (different geometry, FDI numbering). The user wants **one Palmer-style chart, mobile-friendly, intuitive, used everywhere a case-request or clinical work-order asks for teeth**.

**Fix:**
- Adopt `PalmerArchDiagram` style as the canonical interactive chart. Add a thin selectable wrapper `PalmerToothPicker` that:
  - Shows upper + lower arches in Palmer geometry (matches IPR diagram look).
  - Supports tap/click to toggle teeth, shift-tap range, "select arch" buttons.
  - Mobile-responsive (viewBox scales; min 44px hit targets on touch).
  - Optional deciduous toggle.
  - Returns the same `string[]` of FDI codes `ToothChartSelector` produces, so existing storage and downstream code is untouched.
- Replace `ToothChartSelector`'s SVG body with `PalmerToothPicker` (keep the outer "selections list + workType + notes" UX intact).
- All call-sites (Case Submission tooth fields, Quick Capture, Clinical Workflow, Plan Editor IPR pickers) automatically get the unified look.

Files: new `src/components/PalmerToothPicker.tsx`; refactor `src/components/ToothChartSelector.tsx` to render the new picker; no API change for consumers.

---

### Cleanup

After 1–5 land and pass smoke tests:
- Remove the now-dead circular-arch helpers in `ToothChartSelector` (`getToothPositions`, inline SVG arches) — only the selections-list logic remains there.
- Remove the `to="/"` Projects shortcut variant; the sidebar's "Projects" row was double-pointing.
- Consolidate `CaptureCard` rendering paths so Inbox + InboxAll share one grouped renderer.

---

### Out of scope for this pass (explicitly)

- No new email templates, no notification matrix work, no AI surface additions — those landed in earlier batches.
- No backend RLS changes — the new columns inherit existing `quick_captures` policies.
- Knowledge Engine management already shipped in batch 2; not retouched.
- App-wide "every entity has an ID and is linked" audit was completed in passes 5–6 (relational nav + audit logs); only the *new* event_group_id is added here.

---

### Files touched

**New**
- `supabase/migrations/<ts>_quick_capture_event.sql` — `event_name`, `event_group_id`
- `src/components/PalmerToothPicker.tsx`

**Edited**
- `src/hooks/useQuickCaptures.ts` (realtime subscribe order fix + new fields)
- `src/components/Sidebar.tsx`, `src/components/BottomNav.tsx`, `src/components/MoreDrawer.tsx` (Patients → `/dashboard`)
- `src/components/quick-capture/QuickCaptureSheet.tsx` (event name input + tooth-attach)
- `src/pages/Inbox.tsx`, `src/pages/InboxAll.tsx` (event grouping)
- `src/components/quick-capture/AttachToDialog.tsx` (accept ad-hoc tooth/text payload)
- `src/components/ToothChartSelector.tsx` (delegates SVG to PalmerToothPicker; keeps existing API)
- `src/components/ClinicalWorkflowPanel.tsx` (Add-to dropdown wiring)

### Verification
- Manual: open `/`, click Patients → grid loads with filters; save 3 captures with one event name → Inbox groups under one header; pick teeth in Quick Capture → "Add to Finding" opens AttachToDialog with teeth pre-filled; Palmer chart in Case Submission visually matches Plan Editor IPR.
- `npm run build` clean.
- Realtime error from console no longer reproduces (verified by reloading `/inbox` 5×).

