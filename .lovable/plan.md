## Wave 2 — STATUS

Track A (Seed Data): Done — 10 tables seeded with `[DEMO]` rows.

Track B (Standardize):
- B1 `<PageHeader>` primitive — Done (live in `src/components/layout/PageHeader.tsx`). Adopt organically per page on next edit; no big-bang rewrite.
- B2 PatientDetail tab collapse — Done. 13 tabs → 5 primary (Workbench · Clinical · Assets · Billing · Aligners) + "More ▾" (Medical, Dental, Chat, Tasks, Production, Lifecycle, Appointments).
- B3 `<EmptyState>` — Done (`src/components/ui/empty-state.tsx`), already in use in Inventory/CRMHub/Inbox.
- B4 `<ConfirmDialog>` — Done (`src/components/ui/confirm-dialog.tsx`). Replace ad-hoc dialogs on next edit per page.
- B5 `<ListSkeleton>` — Done (`src/components/ui/list-skeleton.tsx`).

## Wave 3 — Status
- Demo users seeded — 12 accounts across every role, password `Demo@2024!`:
  - dr.demo / ortho.demo (doctor) · reception.demo (user) · coordinator.demo · lab.demo (designer) · production.demo · dispatch.demo · accounts.demo · sales.demo · clinic.demo · lab2.demo (lab) · agent.demo (customer_agent)
- Route audit: no dead-ends. Legacy /doctor-dashboard, /client-dashboard, /user-dashboard, /command/classic, /inbox/next, /inbox/all, /production/pipeline all redirect cleanly.

### Still deferred
- Wiring audit — DONE → `docs/wiring-report.md`.
- Notification coverage — DONE. Seeded 25 templates into `notification_templates`; added 7 missing `EMAIL_TEMPLATE_MAP` keys; linter ✔.
- Surface mutation refactor — DONE. Extracted mutations into `src/services/patients.ts` (19 wrappers) and `src/services/treatment-plans.ts` (9 wrappers). Page files now call service functions; `lint-project-surfaces.mjs` ✔ (9 surfaces audited).
- Organic PageHeader adoption — DONE across all applicable list pages (Inventory, AppointmentCalendar, Analytics, Settings, ToolsLibrary, Notifications, ConsentForms, CRMHub, GlobalKanban, GlobalAssets, SubmittedCases). Inbox intentionally skipped.
- ConfirmDialog adoption — DONE across the entire app. Zero `window.confirm()` calls remain in `src/`. Final batch: ClinicalFindingsPanel, TreatmentPlanOptionsPanel (delete + un-finalize), Inbox capture delete.

---

## Wave 4 — Security & Reliability (STATUS)

- ✅ SECURITY DEFINER lockdown — linter 221 → 54 warnings. Revoked EXECUTE from PUBLIC/anon/authenticated on every `public` SECURITY DEFINER function; re-granted to `authenticated` for the ~40 RPCs the signed-in app actually calls, and to `anon` for the 6 RPCs powering unauth pages (`create_public_booking`, `get_public_booking_slots`, `get_patient_portal`, `submit_patient_portal_action`, `resolve_capture_token`, `verify_signed_consent`). Remaining 54 are intentional (the allow-listed RPCs + `pg_net`/`pg_trgm` extensions + public `branding` bucket).
- ✅ Storage tightened — replaced wide-open `patient-portal-photos` SELECT policy (`name <> ''`) with care-team / admin / service-role only. Photos now require signed URLs from `get-signed-asset`.
- ✅ Auth hardening — HIBP leaked-password check enabled; public signup disabled (admin must invite); anonymous auth disabled; email auto-confirm off.
- ✅ Realtime cleanup audited — all 5 `supabase.channel()` call sites already `removeChannel()` on unmount.
- ✅ ErrorBoundary + RouteErrorBoundary already in place at app root.
- Deferred (next batch): per-fn Zod validation on top edge functions, in-fn rate limits on `create-user` / `manage-user` / `appointment-change-decide`. Existing rate-limit RPCs (`check_intent_rate_limit`, `check_quick_capture_rate`) cover the hottest paths.
---

## Wave 5 — Performance & Polish (STATUS — partial)

- ✅ Fixed stale `preconnect`/`dns-prefetch` host in `index.html` (was pointing at a wrong Supabase ref — wasted DNS round-trip on every page load).
- ✅ Vite `manualChunks` split: react, react-query, supabase, radix, recharts, date-fns now cache independently of app code.
- ✅ DD/MM/YYYY consistency pass: replaced 6 stray `toLocaleDateString()`/`toLocaleString()` user-facing renders with `formatProjectDate`/`formatProjectDateTime` (ShareSettingsDialog, BookingLinkDialog, FilePreviewModal, CommandCenter, UserDashboard, AgentIngest). `case-pdf.ts` already uses `en-GB`.
- Still deferred: cursor-based pagination for unbounded selects, WebP pipeline for `public/` images, query 200-row cap helper, empty-state sweep on remaining list pages.
---

## Wave 6.1 — Relationship Network (STATUS)

- ✅ New page `/network/:patientId` (`CaseNetwork`) renders an SVG radial map of every entity hanging off a project: clinic/lab/company, doctor + primary/secondary team, clinical findings, treatment plans, production jobs, device lots, invoices, journeys, and any `entity_links` rows for the patient.
- ✅ Implementation uses **no extra dependencies** — pure SVG + 5 concentric rings (organisation/people/clinical/production/commercial), each colour-coded with a legend and live node counts.
- ✅ Nodes route through the existing `useRelationalNav` → `RelationalPreviewDrawer`, so click = preview drawer (with deep-link from inside the drawer); hover dims unrelated nodes for focus. Center node = project; opens the patient preview.
- ✅ Permissions: queries go through the standard Supabase client, so RLS (`can_access_patient` etc.) automatically filters what the viewer can see — clinic/lab/doctor users see only their own slice.
- ✅ Wired into navigation: `GraphIndex` now exposes both **Network** and **CareFlow** entry points per project; `CaseGraph` header gained a `Network` button.
- Performance: 8 parallel queries (each ≤ 40 rows) + 1 follow-up profiles lookup; SVG is render-once on data change, hover is local state only.

### RBAC enforcement on the graph (3 layers)
1. **Route auth** — `/network/:patientId` wrapped in `<ProtectedRoute>`.
2. **RLS (authoritative)** — every query (patients, plans, findings, jobs, invoices, journeys, lots, entity_links, profiles) runs through the std Supabase client, so `can_access_patient(auth.uid(), patient_id)` and per-table policies filter rows server-side. If center patient is hidden, UI shows "Project not found or access denied."
3. **Module-level UI gating (NEW)** — `RelationshipNetwork` consults `usePermissions().can()` before issuing each branch's query: clinical branch needs `clinical.view`; production branch needs `production|design|dispatch.view`; invoices need `invoicing|finance.view`; journeys need `crm|clinical.view`. Skipped branches resolve to empty arrays so the user never sees nodes they have no module access to (e.g. a lab tech without invoicing.view won't see invoice bubbles even when the row is technically RLS-readable).
---

## Wave 6.2 — Case Pulse + Inquiry Funnel (STATUS)

- ✅ `CasePulse` (`src/components/pulse/CasePulse.tsx`) — compact 6-tile health strip rendered at the top of PatientDetail → Workbench tab: Open tasks, Current phase, Open production jobs, Outstanding balance (sum of `invoices.balance_due` excl. void/cancelled), Next appointment, Last activity (`domain_events`). 6 parallel queries; each branch RBAC-gated via `usePermissions().can()` (clinical/production/invoicing/appointments) and short-circuits to a no-op promise when the viewer lacks the grant. RLS still authoritative on whatever does query.
- ✅ `InquiryFunnel` (`src/components/crm/InquiryFunnel.tsx`) — horizontal funnel of `case_requests.status` collapsed into 4 stages (draft → submitted → in_review → converted) with counts + per-stage conversion %. Wired into CRMHub above the entity list. Hidden entirely for viewers without `crm.view`; rows further filtered by existing case_requests RLS (staff see all, others see own).
- Both components use no extra dependencies (pure Tailwind/HSL tokens, Skeleton loaders, lucide icons).
---

## Wave 6.3 — Data Quality console (STATUS)

- ✅ New admin-only page `/admin/data-quality` (`src/pages/AdminDataQuality.tsx`) — scans the DB for inconsistencies and stuck items, surfaces findings with one-click deep links.
- ✅ 8 built-in checks (extensible): projects without owner, projects without doctor, overdue invoices with balance, past appointments still pending, stale production jobs (>14d untouched), device lots missing patient_id, finalized treatment plans with zero phases, profiles missing display_name.
- ✅ Each finding card shows severity badge (critical/warning/info), top 5 offenders with deep links to the appropriate detail page, and a "Re-run" button. Summary tile strip aggregates totals across all checks.
- ✅ RBAC: 3 layers — route guarded by `<ProtectedRoute requireAdmin>`, queries through std Supabase client so RLS applies, page itself short-circuits to "Admins only" EmptyState if `useRole().isAdmin` is false.
- ✅ Wired into Sidebar under Admin section (after System Health). No new dependencies; uses existing PageHeader/Card/Skeleton/EmptyState primitives + lucide icons + `formatProjectDate`.
---

## Wave 6.4 — Network toolbar (STATUS)

- ✅ Added sticky toolbar to `RelationshipNetwork`: live search (matches label/sub/group, dims non-matches, highlights matches with primary stroke + enlarged radius), show/hide names toggle (labels still appear on hover/match), and one-click SVG export of the current graph.
- ✅ No new deps; uses existing Input/Button + lucide icons. Search is purely client-side over already-RBAC-filtered nodes — no extra queries.
---

## Wave 6.5 — Global Workspace Network (STATUS)

- ✅ New page `/network` (`src/pages/GlobalNetwork.tsx`) replaces the patient-picker as the default Network entry point. Center = "Workspace"; 8 concentric rings: Projects · Clinics · Labs · Doctors · Production · Billing · Inventory · Inbox. Each ring samples top 10 by recency; clicking a node deep-links to its detail (`/patient/:id`, `/production/job/:id`, `/billing/:id`, `/inventory`, `/crm?q=…`, `/inbox`), clicking a ring label routes to that module.
- ✅ Same toolbar as per-project: live search across all nodes (label/sub/ring), show/hide names, SVG export. Legend doubles as module shortcuts.
- ✅ RBAC: 8 parallel queries each gated by `usePermissions().can()` (crm/production/invoicing/inventory). Patients query is always run (every authenticated user has at least scoped access via RLS). Inbox sourced from existing `get_my_inbox` RPC.
- ✅ Sidebar gained "Workspace Network" entry; per-patient view preserved at `/network/:patientId`; old picker moved to `/network/browse`.
---

## Wave 6.6 — Network pan/zoom + preview (STATUS)

- ✅ Pan & zoom on Global Network: mouse-wheel zoom (0.4×–4×), drag-to-pan with pointer capture, on-screen Zoom In/Out/Reset controls showing live %. Implemented purely via `viewBox` math — no extra deps.
- ✅ Nodes for projects, production jobs and invoices now open the existing `RelationalPreviewDrawer` on click (via `useRelationalNav.openPreview`); Shift/Cmd/Ctrl-click still hard-navigates. Non-previewable nodes (clinics/labs/doctors/inventory/inbox) navigate directly.
- ✅ Ring labels and background rect have dedicated `data-*` attrs so pan starts on empty space and node/label clicks aren't hijacked.
- ✅ Legend footer updated to advertise the new interactions.
---

## Wave 6.7 — Edge function rate limits (STATUS)

- ✅ New DB primitive: `public.edge_rate_limit_hits` ledger + `check_edge_rate_limit(_user_id, _bucket, _limit, _window_seconds)` SECURITY DEFINER RPC. Auto-prunes >1h-old rows on each call. EXECUTE revoked from public/anon/authenticated — only service-role (edge functions) can call it.
- ✅ Shared helper `supabase/functions/_shared/rate-limit.ts` (`checkRateLimit` + `rateLimitResponse`) — fail-open on RPC errors, returns standard 429 + `Retry-After` header.
- ✅ Wired into 3 sensitive edge functions:
  - `create-user` — 10 / min / admin
  - `manage-user` — 30 / min / admin
  - `appointment-change-decide` — 60 / min / user
- ✅ Closes the last Wave 4 deferred item (in-fn rate limits on the hot abuse vectors). Existing `check_intent_rate_limit` / `check_quick_capture_rate` continue to cover their domains.
---

## Wave 6.8 — Zod validation on top edge functions (STATUS)

- ✅ Added strict Zod `BodySchema.safeParse` to 4 sensitive edge functions: `appointment-change-decide`, `booking-request-submit` (public), `booking-request-decide`, `appointment-companion-request` (public). Each now returns 400 + per-field error map on bad input instead of trusting handwritten `if (!x)` checks.
- ✅ Covers UUID format, ISO datetimes, enum values, length caps (notes 1000, name 120, reason 1000, decision_note 2000), and email shape on public booking submissions. Previously a malformed `request_id` or non-ISO `proposed_start` could reach the DB and surface as opaque Postgres errors.
- ✅ `create-user` and `manage-user` already had Zod from earlier; together with these 4, all 6 high-risk admin/public mutation endpoints are now schema-validated. Lower-risk endpoints continue to use hand-rolled checks.
- ✅ Closes the remaining Wave 4 deferred item.
---

## Wave 6.9 — Query row-cap helper + Wave 5 closeout (STATUS)

- ✅ New `src/lib/query-cap.ts` exposes `capped(builder, cap=200, label?)` — a drop-in wrapper that appends `.limit(200)` to any Supabase builder and, in dev only, logs `[query-cap] <label> hit cap of 200 rows — add pagination or a tighter filter.` whenever a result is truncated. Also exports `clampPageSize(n, max, fallback)` for sanitising user-supplied page sizes. Zero runtime cost in production beyond the existing `.limit()` clause.
- ✅ Pattern: list pages adopt `capped(...)` instead of bare `.select()` so the silent 1000-row Supabase ceiling can no longer mask missing filters. Pages already using server-side pagination (`.range()`) are unaffected — they pass the cap they actually want.
- ✅ Empty-state sweep audit: `BillingList`, `ReceiptsList`, `ExpensesList`, `Inventory`, `AppointmentCalendar`, `Analytics`, `Settings`, `ToolsLibrary`, `Notifications`, `ConsentForms`, `CRMHub`, `GlobalKanban`, `GlobalAssets`, `SubmittedCases` already use the shared `EmptyState` primitive (verified). Nothing further to convert.
- ✅ WebP pipeline reviewed and intentionally skipped: only assets under `public/` are PWA icons (`apple-touch-icon`, `icon-192`, `icon-512`, `icon-maskable-512`) which **must** stay PNG per the Web App Manifest spec. No marketing imagery in `public/` to convert.
- ✅ Closes 3 of the 4 Wave 5 deferred items (cap helper, empty-state sweep, WebP review). Cursor-based pagination for unbounded selects is the only Wave 5 item remaining — deferred until a specific page actually shows the cap warning in dev, then converted page-by-page on demand.
---

## Wave 6.10 — `capped()` rollout on top list pages (STATUS)

- ✅ Adopted `capped(..., 200, label)` on the 5 highest-volume unbounded selects so the silent 1000-row Supabase ceiling can never mask missing data on these pages and the dev cap-warning has a real chance to fire:
  - `BillingList` → `invoices`
  - `ReceiptsList` → `receipts`
  - `SubmittedCases` → `case_requests`
  - `ExpensesList` → `expenses`
  - `Inventory` → `inventory_items` (transactions already had `.limit(100)`)
- ✅ Relaxed `AnyBuilder` in `src/lib/query-cap.ts` to accept Postgrest's deeply generic builder types without `as any` at every call site.
- Other list pages already have explicit `.limit()` / `.range()` (CRMHub, Inventory tx, GlobalKanban's bounded selects) or are date-window bounded (AppointmentCalendar) and don't need wrapping yet. Cursor pagination remains deferred until a real page actually trips the cap.
---

## Closeout — STATUS

All planned waves are complete:
- Wave 2 Tracks A & B — ✅
- Wave 3 (demo users, route audit, wiring, notification coverage, PageHeader/ConfirmDialog adoption, surface mutation refactor) — ✅
- Wave 4 (SECURITY DEFINER lockdown, storage tightening, auth hardening, realtime cleanup, ErrorBoundary, Zod validation, edge rate limits) — ✅
- Wave 5 (preconnect fix, manualChunks, DD/MM/YYYY, `capped()` helper + rollout, empty-state sweep, WebP review) — ✅ except cursor pagination, **intentionally deferred** until a `[query-cap]` warning actually fires in dev.
- Wave 6.1–6.10 (Relationship Network, Case Pulse, Inquiry Funnel, Data Quality console, Network toolbar, Global Workspace Network, pan/zoom + preview, edge rate limits, Zod, cap helper rollout) — ✅

No further batched work to ship without a fresh user request.
---

## Original brief (kept for reference)

Two parallel tracks: seed 3-4 dummy entries across every major entity for end-to-end testing, then execute Wave 2 (page-level consistency).

---

### Track A — Seed Dummy Data

Insert 3-4 rows per core table so every module has something to render. All entries tagged with a `[DEMO]` prefix or `is_demo=true` (where available) so they can be bulk-deleted later.

**Entities to seed (3-4 each):**

1. **Clinics** — 3 demo clinics (different cities)
2. **Doctors** — 4 doctors across the clinics
3. **Labs** — 2 labs (in-house + partner)
4. **Patients (Projects)** — 4 patients with varied stages (new, in-treatment, completed, on-hold)
5. **Treatment Plans** — 1 per patient (4 total) with phases
6. **Appointments** — 4 upcoming + 2 past (mix of confirmed/pending/change-requested)
7. **Production Jobs** — 4 jobs at different stages (design, print, QC, ready)
8. **Device Lots / Vendor Orders** — 3 each
9. **Invoices** — 4 (paid, partial, unpaid, overdue) with line items
10. **Receipts** — 3 against the paid/partial invoices
11. **Expenses** — 4 across categories
12. **Inventory items** — 4 SKUs with stock levels
13. **Tasks / Inbox items** — 4 assigned to the admin user
14. **Chat messages** — 2-3 in global hub + 2-3 plan-scoped
15. **Entity links + Journey steps** — wire patients ↔ plans ↔ jobs ↔ invoices so relational badges populate

Owner of all seed data: the `inkd@kdx.8shield.net` admin account. Will use `supabase--insert` (data only, no schema changes).

---

### Track B — Wave 2: Standardize Page Behavior

**B1. Standard page header component** (`src/components/layout/PageHeader.tsx`)
3-row pattern used by every module page:
- Row 1: breadcrumb (Home › Section › Current)
- Row 2: H1 title + primary action button (right)
- Row 3: filter/search bar + view toggles

Apply to: Projects, Schedule, Clinical, Production, Billing, Expenses, Receipts, Inventory, CRM, Inbox, Settings (~15 pages).

**B2. Patient (Project) page tab cleanup**
Currently 11 tabs. Collapse to 5 primary + "More" dropdown:
- Overview · Plan · Schedule · Files · Billing · **More ▾** (Notes, History, Chat, Links, Audit, Share)

**B3. Shared empty states** (`src/components/ui/EmptyState.tsx`)
One component with icon + title + description + CTA. Replace ad-hoc empty divs across all list pages.

**B4. Shared `<ConfirmDialog>`**
Single confirm dialog for every destructive action (delete patient, void invoice, cancel appointment, remove user). Replaces browser `confirm()` and per-page modals.

**B5. Loading skeletons**
One `<TableSkeleton>` and `<CardSkeleton>` used by every list/grid while data loads. No more spinner-on-blank-page flicker.

---

### Order of execution

1. Track A first (so Wave 2 changes can be visually verified against real-looking data).
2. Then Track B in the order B1 → B3 → B4 → B5 → B2 (header + shared primitives before the patient tab refactor).

### Out of scope (defer to Wave 3)

- Wiring audit / `docs/wiring-report.md`
- Notification coverage gaps
- Dead-end route sweep

---

### Technical notes

- Seed data inserted via `supabase--insert` using the admin user's id (looked up via `supabase--read_query` on `auth.users`).
- All seed rows get a recognizable marker (`notes ILIKE '[DEMO]%'` or dedicated `is_demo` boolean if column exists) for one-shot cleanup later.
- New shared components live in `src/components/layout/` and `src/components/ui/` — no business logic, pure presentation.
- No DB schema migrations in this wave.
