# Implementation Plan — Selected UX Improvements

Guardrails: zero schema migration, zero feature removal, all existing events/RLS/realtime/change-request loop preserved. Each item is presentation/interaction-layer; service-layer touches reuse existing helpers in `services/aligner.ts`, `services/clinical.ts`, `lib/notifications.ts`, `aligner-confirm-token`.

---

## Appointments

### A2 — Inline change-request badge on confirmed appointments
- Add `useAppointmentChangeRequests(appointmentId)` hook → counts pending/counter_proposed rows; subscribes to `appointment_change_requests` realtime.
- Render pulse dot + count on `AppointmentCard` / calendar event chip.
- Click opens existing `AppointmentChangeRequestsPanel` scoped to that appointment in a Sheet (no new edge fn).
- **Loop closure**: panel already calls `appointment-change-decide` → trigger `supersede_sibling_change_requests` fires → realtime refresh → badge auto-clears.

### A4 — Mobile day-agenda bottom-sheet
- New `<DayAgendaSheet>` mounted in `AppointmentCalendar.tsx`, visible only on `md:hidden`.
- Swipe-up handle (Radix Drawer). Lists today's appointments with 44px tap targets, one-tap "Check in" / "No show" / "Open".
- Reuses existing appointment mutations; no new RPC.

### A5 — SLA timer chip
- New `<SlaChip appointment={a} />` pure-derived (mins/hours to start, color-coded: green >60min, amber 15–60, red <15 / overdue).
- Add to `AppointmentCard`, day-agenda sheet, and patient header.
- 30s tick via single shared `useNow(30_000)` hook to avoid re-render storms.

### A7 — "Next available slot" smart-fill in companion booking
- `findNextSlot(providerId, durationMin, fromDate)` util — fetches provider's appointments for next 14 days client-side, scans 09:00–18:00 in `slotMinutes` steps, returns first gap ≥ duration that passes existing `checkAppointmentOverlap`.
- Add "Next available" button in `PublicBookV2` + `appointment-companion-mint-booking-link` flow.

## Clinical

### C3 — Accept-all / accept-row AI proposals + Undo
- In findings AI review drawer, add per-row "Accept" and header "Accept all" chips.
- On accept, call existing `saveFinding`/`createProcedureRecord`; collect inserted IDs and show `undoToast` (5s) — Undo deletes the inserted rows.
- No new RPC; reuse `lib/undo-toast.ts`.

### C4 — Procedure execution stopwatch
- New `<ProcedureStopwatch procedureId>` in `ProcedureExecution.tsx` header. Start/Pause/Resume buttons.
- Local timer state; on save, fills `started_at` / `completed_at` via existing `updateProcedureStatus`.
- Persist running state in `localStorage` keyed by `procedure:${id}` so refresh doesn't lose it.

### C7 — Auto-link finding → plan section
- After `saveFinding` succeeds, if any `tooth_numbers` overlap with an existing `plan_sections` item for the same patient, write to `entity_links` (`from=finding`, `to=plan_section`, `kind=relates_to`).
- Render an inline "→ Plan §X" jump badge on the finding card.

## FAB + AI Capture

### F2 — Visible route-aware target chip
- In `QuickCaptureSheet` header, render the inferred target (from `targetHintForPath(location.pathname)`) as a clickable chip with caret.
- Popover lets user change target before save. Selection persists in component state for the session.

### F4 — Multi-photo batch capture
- Camera button: tap = single shot, long-press = continuous mode. Continuous appends to in-memory queue with thumbnail grid.
- Review grid (Radix Dialog) with per-thumb delete + "Save N photos" → loops existing single-photo upload path.
- All photos share the same target/patient context.

### F5 — Offline draft queue indicator
- `useDraftAutosave` already persists; add `useDraftQueueStatus()` hook returning `{ pending, syncing, failed }`.
- Render small pill in `AppHeader` (`X pending • Retrying`). Click opens drawer listing drafts with manual "Retry" / "Discard".
- Background `navigator.onLine` listener triggers auto-flush on reconnect.

## Aligner Tracking

### L2 — Overdue stage pulse badge
- New `<AlignerOverdueBadge patientId />` reads `aligner_treatments` + latest `aligner_changes.due_date` < now AND not confirmed.
- Mount in: patient card (kanban, lists), patient workbench header, Inbox row.
- Single shared query via `useQuery(['aligner-overdue', patientId])`, 60s stale.

### L3 — Patient-portal "Confirm wear" with optional selfie
- Extend `aligner-confirm-token` edge fn: `confirm` action accepts optional `photo_base64` → uploads to existing `patient-attachments` storage path, attaches reference in `aligner_changes.notes` JSON or new `confirmed_photo_url` column (use existing nullable text column if present; otherwise store in notes — **no migration**).
- Add file input in `AlignerConfirm.tsx` public page.
- **Trust model**: keep token as auth boundary (no OTP) per current architecture — single-use, 30-day expiry already enforced.

### L4 — Lot tracker collapsed by default
- In `AlignerLotsTracker`, wrap content in Radix Collapsible. Default closed.
- Summary line: `Lot #{n} · {worn}/{total} worn · next due {date}` derived from existing data.

### L5 — Fast-track / Skip → single sheet with reason presets
- Refactor existing dialogs into one `<AlignerJumpSheet action="fast_track"|"backtrack"|"skip">`.
- Reason presets: "Good fit", "Patient comfort", "Doctor decision", "Other (specify)".
- Calls existing aligner service methods unchanged.

### L6 — Photo proof toggle per treatment
- Add `requires_photo_proof` to local UI state read from `aligner_treatments.settings` JSON (already JSONB) — **no migration**.
- Toggle in treatment header; when on, confirm button disabled until photo attached.
- Setting persisted via existing `updateTreatment` path.

### L7 — Bulk confirm both arches
- In `AlignerManageWidget`, when patient has upper + lower treatments with same next-stage number, show "Confirm both arches" primary button.
- Loops existing `confirmStage` once per arch within a single `Promise.all`; single toast.

## Cross-cutting

### X3 — Optimistic UI + realtime reconciliation pattern
- Extract `useOptimisticMutation<T>(mutationFn, realtimeKey)` from `useRealtimePatient`.
- Pattern: apply local update → fire mutation → on realtime echo, reconcile (drop optimistic if server payload arrives, rollback on error).
- Adopt in: calendar drag-reschedule (A1-adjacent), kanban card moves, aligner confirm, finding save.

---

## Files to create
- `src/hooks/useAppointmentChangeRequests.ts`
- `src/hooks/useNow.ts`
- `src/hooks/useDraftQueueStatus.ts`
- `src/hooks/useOptimisticMutation.ts`
- `src/components/appointments/DayAgendaSheet.tsx`
- `src/components/appointments/SlaChip.tsx`
- `src/components/appointments/ChangeRequestBadge.tsx`
- `src/components/clinical/ProcedureStopwatch.tsx`
- `src/components/aligner/AlignerOverdueBadge.tsx`
- `src/components/aligner/AlignerJumpSheet.tsx`
- `src/components/fab/DraftQueuePill.tsx`
- `src/lib/find-next-slot.ts`

## Files to modify
- `src/pages/AppointmentCalendar.tsx` (A2, A4, A5)
- `src/components/appointments/AppointmentCard.tsx` (A2, A5)
- `src/pages/PublicBookV2.tsx` + companion mint flow (A7)
- `src/components/clinical/AIProposalReview.tsx` (C3)
- `src/pages/ProcedureExecution.tsx` (C4)
- `src/services/clinical.ts` (C7 — append entity_link write)
- `src/components/hub/QuickCaptureSheet.tsx` (F2, F4)
- `src/hooks/useDraftAutosave.ts` (F5 — expose status)
- `src/components/AppHeader.tsx` (F5 pill)
- `src/components/aligner/AlignerLotsTracker.tsx` (L4)
- `src/components/aligner/PatientAlignersTab.tsx` (L6, L7)
- `src/components/hub/AlignerManageWidget.tsx` (L5, L7)
- `src/pages/AlignerConfirm.tsx` (L3 UI)
- `supabase/functions/aligner-confirm-token/index.ts` (L3 photo accept)

## Verification (post-build)
1. `bunx vitest run` — all suites green.
2. Manual flows on desktop 1330px + mobile 375px:
   - Approve a change request → badge disappears, sibling siblings superseded.
   - Drag-reschedule with conflict → red glow + blocked.
   - FAB long-press camera → 3 shots → review → save → 3 entries in Inbox.
   - Patient-portal confirm with photo → token consumed, photo attached.
3. `supabase--edge_function_logs aligner-confirm-token` for L3 errors.
4. Realtime echo test: open patient on two tabs, confirm aligner stage on one — overdue badge clears on both within 1s.

## Out of scope (explicit)
- No schema migrations
- No new roles / permission changes
- No notification template changes (already complete)
- No A1, A3, A6, C1, C2, C5, C6, F1, F3, F6, F7, L1, X1, X2, X4, X5
