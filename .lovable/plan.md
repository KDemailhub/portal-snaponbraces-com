## Production-Readiness Pass

### Current state (verified from DB)
- **Services**: All 23 from `Services-2.xlsx` are already present in `presets` (type='service').
- **Invoices**: All 63 unique invoice numbers from the CSV exist with correct payer names and amounts.
- **Receipts**: All 69 payment rows are imported with correct reference numbers, methods, and amounts.
- **Entities**: All 11 payer entities (4 clinics, 6 doctors, 1 lab) exist with dummy users + roles + assignments.
- **No new imports needed** — duplicates are already prevented. Only one cosmetic item: one zero-amount draft invoice exists for Anisa Omary with no `invoice_number`; will purge.

### Audit findings (baseline)
- Supabase linter: **54 warnings** (mostly `SECURITY DEFINER` functions executable by anon/auth, 2 extensions in public, 1 public bucket allowing listing, 0 ERROR-level).
- Security scan: **57 findings**, same categories, no criticals.
- No tables with RLS disabled. No exposed sensitive columns.

---

## Phase 1 — Data integrity & dedup (fast)
1. Purge the 1 stray zero-amount Anisa Omary draft (no `invoice_number`).
2. Verify no duplicate `(invoice_number, reference_number, amount_base)` across receipts.
3. Verify every imported invoice has exactly one entity + one dummy user.
4. Verify `balance_due = 0` and `status='paid'` for all imported invoices.

## Phase 2 — Database security hardening
1. Move `pg_trgm` / `pgcrypto` extensions out of `public` schema → into `extensions`.
2. Revoke `EXECUTE` from `anon`/`authenticated` on internal `SECURITY DEFINER` helpers (e.g., `has_role`, `can_access_patient`, archive RPCs). Keep only the ones genuinely called from the client.
3. Tighten the public bucket `SELECT` policy so anon can read individual objects by path but cannot list bucket contents.
4. Re-run linter — target: **0 SECURITY warnings**.

## Phase 3 — RBAC matrix verification (all 12 roles)
For each role — admin, user, lab, clinic, doctor, production, dispatch, designer, coordinator, customer_agent, accounts, sales — verify in `role_permissions`:
- Module access matches `docs/role-journeys.md`.
- Critical denies exist (e.g., clinic cannot `delete` invoices; designer cannot `view` finance).
- Resource-level grants (invoice/receipt/credit_note/expense) are correctly seeded.
- `usePermissions().can()` matches server `has_permission()` precedence.

Fix any drift via a single seed migration.

## Phase 4 — Route & UI access guards
1. Cross-check every `<Route>` in `src/App.tsx` against `ProtectedRoute` `allowedRoles` / `requirePermission`.
2. Ensure every destructive button uses `<Can action="delete">` or equivalent.
3. Verify `RoleHome` redirects per role land on a page that role can actually access.
4. Add missing `RouteErrorBoundary` wrappers where needed.

## Phase 5 — Archive/soft-delete coverage
Confirm soft-delete + restore is wired on: `invoices`, `receipts`, `expenses`, `settings_entities`, `presets`, `patients`, `production_jobs`, team users. Any destructive flow not routed through Admin → Archives gets fixed.

## Phase 6 — Edge functions review
1. List all 50+ edge functions; check each has CORS, input validation (zod), and proper auth-gate or service-role usage.
2. Verify `verify_jwt` setting matches function intent.
3. Run `supabase--test_edge_functions` on the ones with test files.
4. Fix any function returning unhandled 500s.

## Phase 7 — Auth hardening
1. Enable `password_hibp_enabled` (leaked-password check).
2. Confirm signup is disabled (Google sign-in only allowed for pre-registered emails — already in memory).
3. Confirm `/reset-password` page works end-to-end.
4. Verify session refresh + impersonation flows.

## Phase 8 — Notification, email, realtime
1. Run `scripts/lint-notification-coverage.mjs` — fix any missing coverage.
2. Verify `process-email-queue` cron is healthy.
3. Verify realtime subscriptions on `messages`, `notifications`, `production_jobs`, `invoices`, `receipts`.

## Phase 9 — Performance & resilience
1. Run `scripts/lint-project-surfaces.mjs` — fix any direct supabase mutations bypassing services.
2. Lazy-load remaining heavy routes.
3. Add error boundaries to any unwrapped top-level page.
4. Quick check: bundle size, slow queries, n+1 in dashboards.

## Phase 10 — Final written checklist report
Deliver `docs/production-readiness-report.md` containing:
- ✅/❌ per phase with counts and links to fixed files.
- Linter & security scan before/after numbers.
- Per-role access matrix table.
- Known residual risks + recommended next steps.
- Sign-off checklist for go-live.

---

### Out of scope (call out, don't fix unless asked)
- Custom domain DNS, billing/Stripe wiring, multi-tenant isolation beyond current company-scope, mobile PWA install flow polish, analytics dashboards re-design.

### Estimated work
~8–10 migrations, ~30–50 file edits, 3 lint scripts re-run, 1 report file. No new features. Existing UX/visual design untouched.
