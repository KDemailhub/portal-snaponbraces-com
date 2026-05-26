
## Goal

Close out the production-readiness gaps you flagged: public share links (plan / phase / journey / patient-portal / booking / companion) must load on `portal.snaponbraces.in`; logged-in non-admin users (user / doctor / clinic / patient) must see plan attachments (images, video, audio, files); the "More" dropdown must overlay correctly; and we must confirm RBAC wiring across all 13 roles with no dead nav items, no orphan routes, and no asset access regressions. Email config stays deferred per your note.

## Investigation already done

- Edge fn `get-shared-report?token=…&type=journey` returns `ok:true` with full payload for the screenshotted Chris Magala link — so the **DB + edge fn are healthy**. The "not currently shared" page therefore means the **published build at `portal.snaponbraces.in` is stale** (built before the recent journey share + UnpublishedNotice copy fixes) OR `VITE_SUPABASE_URL` / `VITE_PUBLIC_SHARE_BASE_URL` is missing in that build.
- `DropdownMenuContent` is `z-50` but is not wrapped in a `Portal`, so it can be clipped by ancestor `overflow-x-auto` on the sticky tab strip (`z-[9]`). That matches your "popup behind tab" symptom.
- Plan asset rendering for users uses the same `plan_sections` rows as admin, but `case-files` storage is private — signed URLs are only minted in a few code paths (edge fn for public shares, `useAssetUrl` for admin views). For in-app non-admin viewers we currently render `sec.file_url` raw — which is a `case-files` private path that 403s for anyone without an admin grant.

## Plan

### 1. Public share links — make the published portal trustworthy

- Add a one-line build-time guard in `src/lib/share-utils.ts` that logs (and surfaces in `UnpublishedNotice` debug attr) when `VITE_PUBLIC_SHARE_BASE_URL` or `VITE_SUPABASE_URL` are missing, so a stale build is obvious.
- In `JourneyView` / `ReportView`, distinguish three states instead of one:
  - network/CORS failure → "Connection problem, retry"
  - `ok:true` but empty (no phases/plans) → "Nothing has been published in this journey yet"
  - `revoked` / `expired` / not-found → existing `UnpublishedNotice`
- Bump `process-email-queue`-style noop redeploy of `get-shared-report` to ensure the live edge fn matches the repo (already verified; this step is just `deploy_edge_functions` to be safe).
- Republish the app so `portal.snaponbraces.in` picks up Pass 3 + journey route. After republish, re-test the exact URL in the screenshot.

### 2. Plan attachments visible to user / doctor / clinic / patient

- Add `resolveSectionMediaUrls` helper to `src/services/treatment-plans.ts` that mirrors the edge fn's logic: prefers `data_json.storage_path` → mints a signed URL via `supabase.storage.from('case-files').createSignedUrl(path, 21600)`; falls back to legacy `file_url`.
- Update `PlanEditor.tsx`, `PatientPortal.tsx`, and `PlanCard.tsx` (anywhere plan_sections of type `image`/`video`/`audio`/`file` are rendered in-app) to call that helper instead of using `sec.file_url` directly.
- Verify `case-files` storage RLS allows authenticated reads via the `can_access_patient(patient_id)` helper, so users with a clinic/doctor/patient link to the patient can mint signed URLs without round-tripping through the edge fn. If the policy is missing, add it in a migration.
- Confirm `useAssetUrl` is used by `assets` tab — fix any spot still rendering raw paths.

### 3. "More" dropdown z-index / overlap fix

- Wrap `DropdownMenuContent` and `PopoverContent` in `DropdownMenuPrimitive.Portal` / `PopoverPrimitive.Portal` in `src/components/ui/dropdown-menu.tsx` and `src/components/ui/popover.tsx` if not already.
- Keep `z-50` on the content; the portal escapes the sticky tab strip's stacking context, so it will always render above tabs and pulse cards.

### 4. RBAC sweep across all 13 roles

- Run both lint scripts (`scripts/lint-project-surfaces.mjs`, `scripts/lint-notification-coverage.mjs`).
- Add a new `scripts/lint-rbac-nav.mjs` that, for each role in the matrix, walks `NAV_CATALOGUE`, calls `has_permission` via SQL for each entry's required module/action, and flags any nav item that resolves to a route the role cannot open (or routes the role can open but that have no nav item). Output a CSV under `docs/rbac-coverage.csv` and append a section in `docs/production-readiness-report.md`.
- Manually walk the 5 highest-risk roles (`user`, `doctor`, `clinic`, `patient`, `coordinator`) through: dashboard → projects list → patient detail → plan view (with attachments) → share link → inbox → notifications. Record any 403 / blank tab / hidden asset in the report and fix.

### 5. Verify & document

- Re-run `lint-project-surfaces` + `lint-notification-coverage` + new `lint-rbac-nav`. All must be green.
- Test the original journey URL after publish: expect Chris Magala's plan + IPR + Movement + images.
- Append a Pass 4 closure section to `docs/production-readiness-report.md` covering: share link verification table (7 surfaces × pass/fail), asset visibility matrix (4 roles × 4 media types), dropdown fix, RBAC lint output, deferred items (email custom domain only).

## Technical notes

- No DB schema changes expected beyond an optional storage policy for `case-files` reads via `can_access_patient`.
- All UI changes are in presentation layer (`*.tsx` pages + `ui/dropdown-menu.tsx`, `ui/popover.tsx`).
- Edge functions: only redeploy `get-shared-report` (no code change needed unless the empty-journey distinction in step 1 needs server help — confirmed it doesn't).
- Republishing the app is the single hard prerequisite for fix #1 to be visible to end users.

## Out of scope

- Email custom-domain config for `info.inkd.snaponbraces.com` (you'll do this in a separate workspace).
- Net-new features. This pass is hardening only.
