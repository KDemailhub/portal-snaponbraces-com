

# Final polish pass: share links, branding, tools RBAC, patient role audit

Six surgical changes plus one open question at the end. No data model churn, no breaking changes.

---

## 1. Share links (journey / phase / plan / report) — verify + harden

**Today:** `/journey/:token`, `/phase/:token`, `/report/:token`, `/plan/:id` are all wired through `get-shared-report` edge function with `is_share_token_valid()` gating. Working, but two gaps:

- When a token is **revoked / expired / never published**, current page shows a generic error that mentions the platform.
- The unauth viewer header uses the snap-on logo correctly, but the `<title>` and `<meta>` still fall back to defaults in some routes.

**Fix:**
- Replace the error states in `JourneyView.tsx`, `ReportView.tsx`, and the phase route with a single shared `<UnpublishedNotice>` component: snap-on logo, line "This treatment report is not currently shared. Please contact your clinician for the latest version.", contact email link. No mention of Lovable, no mention of platform internals.
- Set `<title>` and Open Graph tags per share route to `Snap-on Braces — Treatment Report` (or phase/journey equivalent) so the social-card and browser tab read clean.
- Confirm `index.html` favicon + apple-touch-icon point to the snap-on mark (already wired — will re-verify).

---

## 2. Lovable branding scrub

**Sweep + remove:**
- `index.html` — meta descriptions, OG tags, twitter card.
- `public/manifest.json` — name, short_name, description.
- `public/robots.txt` — drop any Lovable references.
- 404 page (`NotFound.tsx`) — replace stock copy with snap-on wording.
- Auth page footer / loading screens — audit for stray "Powered by" strings.
- Hide the Lovable badge on the published deployment (separate one-line action).

Result: any visitor — authed or anonymous, valid token or not — sees only Snap-on Braces branding.

---

## 3. Tools Library — proper RBAC picker

**Today** (`src/pages/ToolsLibrary.tsx`): visibility = `everyone | roles | users`, but the "users" picker accepts raw UUIDs typed in. Not usable.

**Change:**
- Replace the UUID input with a **multi-select live-search picker** powered by the existing pattern in `CommunicationHub` / `Messages` (typeahead against `profiles` joined with `user_roles`).
- Show: avatar initial · display name · role chip · clinic/lab tag (if any).
- Search across: display name, email, clinic name, doctor name (so admin can type "Dr. Mehta" or "Acme Lab" and find the right people).
- Support filtering the picker by source: **All users** · **Team (staff roles)** · **Doctors/Clinics (CRM)** · **Patients**. Tabs at the top of the picker.
- For the `roles` mode: existing role checkboxes stay, but add helper text showing the live count of users in each selected role so admin knows the blast radius before saving.
- Selected users render as removable chips below the picker.

No schema change — `allowed_user_ids uuid[]` already exists.

---

## 4. NotificationBell symmetry — already merged, will verify

Confirm `NotificationBell.tsx` reads `notificationsUnread` from `useNavCounts` and that the realtime channel collision fix in `useNavCounts.tsx` (random suffix) is still in place. No code change expected unless a regression is found.

---

## 5. Auth email branding — flip the switch

Templates and `auth-email-hook` are deployed. Will check current domain status; if `notify.portal.snaponbraces.in` is verified, scaffolding activates automatically. If still pending, surface the verification panel link so user can finish it. No new code — this step is a status check + nudge.

---

## 6. Patient role audit (sanity sweep)

Re-confirm:
- `PatientPortal` is the only landing for `isPatient` (already in `Index.tsx`).
- BottomNav `patientTabs` excludes Cases / New / More-admin items (already correct).
- `patient_portal_summary()` RPC scopes strictly via `user_assignments` of type `patient` — verified in DB function listing.
- Patient cannot reach `/dashboard`, `/crm`, `/settings`, `/team`, `/billing` (admin) — `ProtectedRoute` already gates these; will spot-check the route table in `App.tsx`.
- Tools tab visibility for patients: tools with `visibility='everyone'` or `visibility='users'` containing the patient's UID will show; tools restricted to staff roles won't. Confirmed by RLS clause.

If any gap found during the sweep, it gets patched in the same pass.

---

## 7. The cephalometric tool itself — adapt or not?

You asked whether `ceph1.html` can be adapted into the app proper. **Yes, safely** — but with one important fork in the road:

**Option A — Keep it in Tools Library (recommended).**
Upload `ceph1.html` as-is into the new Tools Library, restrict to doctor/clinical/admin roles. Zero risk: it runs sandboxed, can't see patient data, can't write anywhere. Doctor opens it as a standalone calculator, copies values manually into the clinical note. **Ship today.**

**Option B — Native ceph module wired to a patient.**
Port the SVG/JS into a React component under the Plan Editor with:
- "Open ceph analysis" button on a patient's lateral cephalogram asset
- analysis values saved into a new `ceph_analyses` table linked to `patient_id` + source `asset_id`
- printable report card shown in Journey view alongside IPR / movement
- prefill from prior analysis for the same patient (longitudinal tracking)

Risk profile of Option B: low if scoped tightly. The math is deterministic, the UI is canvas-based, and we'd persist only numeric measurements + the landmark coordinates (small JSON). It does NOT touch billing, production, or any other module. Worst case if buggy: a doctor sees wrong numbers in one view and ignores them — same risk as a paper analysis.

**My recommendation:** Ship Option A this pass (zero new code — it's already supported by Tools Library). If after a week of clinical use the team wants the values to flow into plans/reports, do Option B as its own focused feature.

---

## What I will NOT touch this pass
- Database schema (no migrations)
- RLS on existing tables
- Production / billing / clinical flows
- The `tools` table structure (already correct)

---

## Deliverables in this run
1. Shared `UnpublishedNotice` component + wired into journey/phase/report routes.
2. Per-route `<title>` / OG tags for share pages.
3. Lovable-branding scrub across `index.html`, `manifest.json`, `robots.txt`, `NotFound`, auth page.
4. Hide "Edit with Lovable" badge on published builds.
5. Tools Library: replace UUID input with multi-select live-search picker (All / Team / CRM / Patients tabs, role-count hint).
6. Auth-email status check + activation note.
7. Patient-role sanity sweep with spot-fixes if needed.
8. Tools Library: pre-load `ceph1.html` as the first sample tool (Option A).

Reply **continue** to execute. If you want Option B (native ceph module) instead of or in addition to A, say "ceph native too" and I'll add it as a follow-up task.

