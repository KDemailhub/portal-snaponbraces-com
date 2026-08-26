# Ceph-VTO Analysis Module

A cephalometric tracing + VTO simulation workspace inside the app, riding entirely on machinery that already exists. No new access decision anywhere.

## Answers first

### 1. Where analysis state lives

Two tables, not many:

- `ceph_analyses` — one row per analysis. Columns: `patient_id` (the project id, the access anchor), `plan_id` (nullable), `image_asset_id` (nullable FK to `assets`), `title`, `norm_pack` (text key), `status` (`draft` | `complete`), `calibration` (jsonb), `landmarks` (jsonb), `measurements` (jsonb, derived + cached), `tracing` (jsonb), `created_by`, timestamps, `is_deleted`.
- `ceph_vto_scenarios` — one row per what-if scenario on an analysis: `analysis_id`, `name`, `params` (jsonb), `outputs` (jsonb), `sort_order`, timestamps.

Landmarks/measurements/tracing are a single coherent document mutated as a whole — jsonb, not a row per landmark. Scenarios are separately listed, compared and deleted, so they get rows.

Relationship: `patient_id` is mandatory and is the only thing RLS reads. `plan_id` is optional — an analysis may stand alone or attach to a treatment plan. Recommendation: **either**, with attach-later supported, because the report path (below) is cheapest when a plan exists.

RLS on both tables: `USING (public.can_access_patient(auth.uid(), patient_id))` on `ceph_analyses`, and on `ceph_vto_scenarios` via `EXISTS (select 1 from ceph_analyses a where a.id = analysis_id and public.can_access_patient(auth.uid(), a.patient_id))`. No new predicate, no change to `can_access_patient`.

### 2. What a report becomes

Your expectation holds, with one seam worth naming.

The report is generated as a self-contained HTML document, uploaded to `case-files` through the existing asset path, and recorded in `assets` (+ `asset_links` to the project) exactly like any other case file. Signed-URL reads use `getAssetUrl` unchanged.

Sharing: the existing token mechanism is **owned by rows** — `treatment_plans.share_token` (+ `share_token_pin_hash`, `share_token_expires_at`, `share_token_revoked_at`), `phases`, `journeys`. `get-shared-report.server.ts` accepts exactly `report | phase | journey`. So:

- **Recommended, zero new mechanism:** publishing a ceph report writes a `plan_sections` row of `section_type = 'cephalometric'` (already rendered by `PlanContentTabs` and `ReportView`, with `htmlDoc`/`file_url` support) on the analysis's treatment plan. It then shares through the plan's existing token — same PIN, same expiry, same revoke, same `share_link_views` logging, same service-worker exclusion (share routes are already never cached).
- **A standalone shareable analysis with no plan is the seam.** It would need a fourth `type` in `get-shared-report` plus its own token columns — i.e. a new share surface. Flagging it as you asked: my recommendation is do not build it. If an analysis has no plan, publishing prompts "attach to a plan (or create one) to share".

### 3. Half-finished work

`useDraftAutosave` does not fit — it is hard-wired to `case_requests` (`is_submitted`, `patient_name` heuristics). Analysis state is server-side by design, so it needs its own debounced saver: `useCephAutosave`, same shape (debounce, status, `savedAt`), writing to the `ceph_analyses` row created on first landmark. `status='draft'` until published. Resume is just reopening the row. Nothing lives only in localStorage, so leaving the tab or switching device resumes cleanly; offline behaves like every other mutation surface — `SubmitButton`/save gates on degraded/offline via the existing connection sensor.

### 4. The image path

No new upload path.

- Existing image: query `assets` for the project (via `case_id`/`related_id` + `asset_links`) filtered to image types, and offer them in a picker. Ceph candidates are surfaced first by existing `tags`/`category` (`lateral_ceph`, `radiograph`) with all project images available behind "show all".
- New image: the existing project asset uploader, existing per-bucket size/MIME limits, existing `asset_links` write. The module records only `image_asset_id`.

### 5. Roles

Rides on clinical — no new permission module. Reaching the module: `can_use_tool(auth.uid(), 'ceph-vto')` for the entry point (tool assignment already exists per role/user), and per-project access from `can_access_patient`. Publishing a report reuses the same check the plan editor already applies for editing plan content. Nothing new to seed beyond one row in `tools`/`tool_assignments`, which is data, not logic.

### 6. What this does not touch

- No money: no invoices, estimates, receipts, rate cards, contribution ledger.
- No provisioning: no signup, invites, org creation, module toggles.
- No org/Circle changes.
- No change to `can_access_patient`, `can_read_entity`, `user_visible_project_count`, or any RLS helper.
- No new share-link mechanism, no new token table, no change to `get-shared-report`'s accepted types.
- No new upload path, bucket, or storage limit.
- No changes to notifications, email, production, inventory, appointments.
- No edge functions.

## Turn-by-turn

Parity (`access_parity_take`) is expected **byte-identical** through Turn 4, since nothing outside the module reads the new tables. Turn 5 is the first turn where an existing surface (plan/report rendering) reads ceph-authored content — and it reads `plan_sections`, which is already governed.

**Turn 1 — Schema only. SHIPPED.** `ceph_analyses`, `ceph_vto_scenarios`, grants, RLS via `can_access_patient`, `updated_at` triggers, plus the `tools` row for `ceph-vto` (`kind='app'`, `storage_path='native://ceph-vto'`, `visibility='roles'`, category `clinical`). No UI.

Proof, measured (not service-role):

- Seeded one `ceph_analyses` row + one `ceph_vto_scenarios` row on project `c944e607…` (Test Patient One) with the service key.
- **Signed in for real via password grant as `test.doctor@inkd-test.local`** (member of that project's clinic): saw `1` analysis and `1` scenario; insert with `created_by = auth.uid()` returned `201`; update returned `200`.
- **Signed in for real via password grant as `test.sales@inkd-test.local`** (sales role): `SELECT` on `ceph_analyses` returned `0` rows and on `ceph_vto_scenarios` returned `0` rows; insert was refused with `42501 new row violates row-level security policy`. This login holds no other path to that patient — `user_assignments` = 0, `circle_members` (member_type='user') = 0, projects where it is `primary_user_id`/`secondary_user_id` = 0, `user_roles.role='admin'` = 0.
- Parity snapshot after (`post_ceph_turn1`): permission 1440 rows / 331 granted / `a7605cc8cae744d5448f802a78384589`; project 620 rows / 93 granted / `f7fd19cb271b48f2e755b036fac4b7e5` — identical to the standing baseline.
- All proof rows deleted; `ceph_analyses` and `ceph_vto_scenarios` are empty. Temporary passwords were random per run and never recorded.


**Turn 2 — Module shell + image picker. SHIPPED.** Routes `/ceph` and `/ceph/$analysisId` under `_shell` + `ProtectedRoute`; index lists analyses (capped 200) with search and a project picker limited to what RLS already returns; workspace page renames, selects/uploads the radiograph and previews it via the existing signed-URL path. `ToolViewer` now hands `native://` tools to their in-app route instead of the asset signer — that was the "Object not found" blank screen. Verified signed-in in a real browser: `/ceph` renders with its empty state, `/tools/ceph-vto` redirects to `/ceph`, no console errors. Guards after: soft-delete 78 (at baseline), uncapped-queries 242 (at baseline), schema-drift clean, project-surfaces pass.

Original scope for reference — Route under `_shell` (`/ceph`, `/ceph/$analysisId`), project picker limited to projects the user can already see, existing-asset picker + existing uploader, create/resume list. Analysis row created, no tracing yet.

**Turn 3 — Tracing and measurements. SHIPPED.** Landmark placement (28 points incl. optional), calibration (mm/px), norm-pack selection, 51-parameter measurement table with norm bands and readings, and server-side debounced autosave (`useCephAutosave`). Verified signed-in in a real browser on project LINDA MAY SCANLEN: placed all 18 required landmarks, entered a known distance (0.0906 mm/px), reloaded the page — points, calibration and norm pack all resumed, 45 of 51 parameters computed, no console errors. The active-landmark target is derived from placed points (no effect-driven state), which fixed a case where clicking the film placed nothing. Guards after: uncapped 242/242, soft-delete 78/78, schema-drift clean, build OK.

Original scope for reference — Landmark placement on the signed image, calibration, norm pack selection, computed measurements table, autosave (`useCephAutosave`) with resume. Ported from the uploaded `inkd-ceph-master-suite-v32.html` reference as React components inside this app (not embedded as an iframe tool).

**Turn 4 — VTO scenarios.** Scenario CRUD, parameter sliders, predicted overlay, comparison view.

**Turn 5 — Report + share.** Generate the report document, store as an asset linked to the project, write the `cephalometric` `plan_sections` row on the attached plan, and share through the plan's existing token (PIN/expiry/revoke UI already exists). Standalone analyses prompt to attach a plan.

Publication rule, stated up front (Turn 5 implements exactly this, no discovery-by-bug):

1. **Publish snapshots; it does not freeze the analysis.** Publishing renders the current state into an immutable report asset and stamps `published_at`. The analysis row stays editable and autosave keeps writing to the same draft fields.
2. **A published report never mutates.** Further edits do not change the already-shared document. The shared link always shows the exact snapshot that was published.
3. **Revision = re-publish = new asset, same share token.** Re-publishing writes a new report asset and repoints the existing `plan_sections` row at it. PIN, expiry and revocation are untouched, so a recipient's link keeps working and shows the newest published snapshot. No new token is minted.
4. **Mid-edit publish is allowed** — the snapshot is taken at the moment of the publish click; in-flight autosaves land in the draft and simply belong to the next revision.
5. The UI shows "Published <time> · edited since" whenever `updated_at > published_at`, with a single **Re-publish** action.


**Turn 6 — Polish and guards.** Offline gating check, uncapped-query and schema-drift baselines unchanged, docs entry in the navigation map and role-access matrix.

## Technical notes

- Tables carry `is_deleted` to satisfy the soft-delete lint baseline; all module queries are `.limit()`-capped to satisfy the uncapped-query guard.
- Report HTML is sanitized on render through the existing `HtmlDocFrame` path — the same one `cephalometric` sections already use.
- Service-worker exclusion needs no change: `/report/*`, `/phase/*`, `/p/*` are already never cached.

## Note on the email domain

Reconfiguring `info.inkd.snaponbraces.com` is untouched by this work and can be picked up whenever you return to this workspace.
