# Wiring & Health Audit — what's solid, what's loose

## Green (verified just now)
- TypeScript: `tsc --noEmit` clean (0 errors).
- Vitest: 2 files / 4 tests passing.
- Notification coverage: all 45 email-enabled events have branded templates.
- All 75 page components are routed in `src/App.tsx` (no orphans).
- All 4 companion-link edge functions present and wired: `appointment-companion-request`, `appointment-companion-counter-respond`, `appointment-companion-mint-booking-link`, `appointment-change-decide`. Counter-proposal now visible (RPC fix landed).
- Storage bucket `patient-portal-photos` exists with both staff-write and patient-link-upload policies — L3 selfie path works end-to-end.

## Bugs / loose wires found

1. **ChangeRequestBadge deep-link is broken**  
   Badge navigates to `/appointments?request_id=<appointmentId>`, but the panel looks for `acr-${request_id}` (a *change-request* id, not appointment id). Result: click works, panel opens, but the right row isn't focused/highlighted.  
   *Fix:* badge passes `?appointment_id=<id>`; panel also accepts `appointment_id` and highlights the matching row.

2. **Dead code — `useOptimisticMutation`**  
   Hook exists, has zero consumers (X3 was never wired). Either remove it or wire it into the one realistic call-site (calendar drag-reschedule).  
   *Plan:* delete the file (low-risk; can be re-added when X3 is actually built).

3. **AlignerOverdueBadge only on `PatientAlignersTab`**  
   Plan called for it on Inbox row and AlignerManageWidget header too. Not wired there.  
   *Fix:* add the badge to AlignerManageWidget header (single import + one JSX line). Skip Inbox row (would need row-shape changes — too risky now).

4. **`src/pages/Billing.tsx` has a `TODO` and `console.error` noise**  
   Not blocking; flag for cleanup later.

5. **Project-surface lint failure (pre-existing, not from this branch)**  
   `PatientDetail.tsx` (20 direct mutations) and `PlanEditor.tsx` (9 direct mutations) bypass the service layer — they should route through `src/services/*` so realtime, audit and `entity_links` stay consistent. Out of scope for this turn (real refactor), flagged as tech debt.

6. **Lint noise (682 `no-explicit-any` errors across the project)**  
   Pre-existing, non-blocking. Not in this turn's scope.

## Mobile compatibility — quick scan
- 7 files use the `useIsMobile` hook for responsive forks — good coverage.
- 26 surfaces use `overflow-x-auto` for tables/strips — safe on mobile.
- A few fixed widths (`w-[140px]`, `w-[280px]` on Sheets) — fine, all on filter selects or side sheets which are desktop-only.
- No layout-breaking `min-w-[600px]` style anti-patterns found.

## Items intentionally left alone (per "avoid high-risk modifications")
- L7 "Confirm both arches" — would touch `AlignerManageWidget.tsx` (1098 lines).
- C3 / F2 / F4 — target components (`AIProposalReview`, `QuickCaptureSheet`) don't exist as named in this codebase; would require new components.
- Service-layer refactor of `PatientDetail.tsx` / `PlanEditor.tsx`.
- Lint cleanup of 682 `no-explicit-any` errors.

## Plan: surgical fixes only (5 minutes, low risk)

1. **Fix ChangeRequestBadge deep-link**
   - `ChangeRequestBadge.tsx` — change navigate target to `?appointment_id=<id>`.
   - `AppointmentChangeRequestsPanel.tsx` — also read `appointment_id` query param; when present, scroll to and ring-highlight the first row whose `appointment_id` matches.

2. **Wire `AlignerOverdueBadge` into `AlignerManageWidget` header** (next to the patient name).

3. **Delete dead hook `src/hooks/useOptimisticMutation.ts`** (no consumers).

4. **Verify**: `tsc --noEmit`, `vitest run`, and confirm the badge focuses the right row by reading the panel route handler.

## Files to touch
- `src/components/appointments/ChangeRequestBadge.tsx` (1 line)
- `src/components/appointments/AppointmentChangeRequestsPanel.tsx` (~5 lines added in the focus effect)
- `src/components/hub/AlignerManageWidget.tsx` (2 lines: import + JSX)
- delete `src/hooks/useOptimisticMutation.ts`

## Out of scope (will not touch in this turn)
- Anything in PatientDetail / PlanEditor service refactor
- AlignerManageWidget structural changes (only header badge)
- Lint cleanup / any-type purges
- New components (C3 / F2 / F4 / L7)
