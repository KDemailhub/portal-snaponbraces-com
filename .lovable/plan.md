# Tighten plan workbench: one Edit, one tab, confirm companion link

## 1. Why two Edit buttons today
`src/pages/PlanEditor.tsx` currently renders Edit twice in view mode:
- **Header bar** (line 1038–1041) — small "Edit" pill on the right of the title.
- **Status banner** (line 1076–1086) — "This plan is in *published* mode. Click **Edit** to make changes." with its own Edit button.

Both call the same `setIsEditing(true)`. Two buttons is leftover from when the banner was the only entry point. Image-46 shows them stacked.

**Fix:** keep the **header Edit** as the single action. Convert the banner into a passive read-only notice (no button), e.g.:
> "Read-only — this plan is *published*. Use **Edit** above to make changes."
Same treatment for `draft`/`approved` states.

Result: one Edit button in view mode; in edit mode the header already shows Save / Discard / Publish (no banner).

## 2. Why a new tab opens on Edit
`useOpenTabs.routeId()` already collapses `/plan/:planId` onto `plan:<id>`, so re-opening the *same* plan never duplicates. The duplicate the user is seeing is **plan tab vs patient tab** — the workbench shows the plan inline under `/patient/:id`, but clicking Edit navigates to `/plan/:planId`, which is a *different* resource id and therefore a new tab (image-47 bottom strip: `MUGULUSI…`, `Anisa Omary · Orthodon…`, `Anisa Omary`).

**Fix (no business-logic change, presentation only):**
- In `PlanEditor.tsx`, when the route is reached from a patient context (we already know `patient_id` from the loaded plan), **skip `upsertTab` for `/plan/:id`** and instead update the existing `patient:<id>` tab's route to `/patient/<patient_id>?tab=workbench&plan=<planId>&edit=1`.
- In `PatientDetail.tsx` workbench, read `?edit=1&plan=…` and mount the inline `PlanEditor` with `isEditing=true`. The "Edit" pill inside the inline plan card already routes via `navigate`, so swapping the target keeps everything within the patient tab.
- Net effect: one tab per project (patient), Edit toggles the inline editor in place, no extra plan tab spawned. Direct visits to `/plan/:planId` (e.g. notification deep links) continue to open their own tab as today.

Files touched:
- `src/pages/PlanEditor.tsx` — remove banner Edit button; gate `upsertTab('/plan/:id')` when opened from patient workbench.
- `src/pages/PatientDetail.tsx` — honour `?plan=&edit=1` in the workbench tab.
- (Optional) `src/components/clinical/PlanCard.tsx` (or wherever the inline Edit lives) — flip to local edit toggle instead of `navigate('/plan/:id')`.

## 3. Companion-link status
The Patient Portal (companion link) restructure **is done**:
- 4-pill mobile row: **Today · Aligners · Care · Billing** plus a **More** dropdown for Consents / Receipts / Notes (`src/pages/PatientPortal.tsx` lines 305–383).
- "Today" landing now leads with the **aligner due mini-tracker** above the journey timeline.
- New RBAC keys (`aligner.manage.self`, `appointments.create.self_book`, `assets.create.progress_photo`, `clinical.edit.sign_consent`, …) are seeded for the `patient` role and overridable per role/user from Admin → Permissions.

If the user is not seeing changes, they are likely on `/patient/:id` (staff workbench) instead of `/portal/:patientId` (companion link). The plan adds a one-liner verification step:
- Open the share link from PatientDetail → "Copy Patient companion link" and confirm the new pill row + Aligners-on-Today render at mobile widths.

No further work pending on the companion link itself; the appointment-request → staff notification trigger from the previous plan is the only remaining item, and is **out of scope** for this turn (it's a backend/notification change, not the UI dedup the user asked about). I'll surface it separately if you want it bundled.

## Verification
- Open a published plan from the patient workbench → expect **one** Edit button.
- Click Edit → bottom tab strip count stays the same; URL updates within the patient tab.
- Reload `/patient/:id?tab=workbench&plan=…&edit=1` → editor opens directly in edit mode.
- Open `/plan/:planId` directly (deep link) → still spawns its own tab (unchanged).
- Visit `/portal/:patientId` on a phone width → 4-pill row + Today shows aligner card.
