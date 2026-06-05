
# Production Readiness Review

Reviewed `docs/production-readiness-report.md`, `docs/handoff.md`, `.lovable/plan.md`, lint scripts, edge functions, routes, and recent asset/uploader refactor.

## Overall verdict

**Ship-ready.** Core data integrity, RBAC matrix, auth hardening, share endpoints, realtime, archives, and email branding are all green. Remaining items are polish/backlog, not launch blockers.

## What's confirmed green

- Notification coverage lint **13/13 PASS**, project-surface lint **9/9 PASS**.
- Dependency scan: 0 high/critical.
- All 95 public tables have RLS enabled; permission matrix seeded for all 13 non-admin roles.
- Auth: HIBP on, public signup off, anon disabled, email verification required, Google sign-in gated.
- Email sender domain now consistent (`notify@info.inkd.snaponbraces.com` in both `send-transactional-email` and `auth-email-hook`) — Pass 4 P1 #1 resolved.
- Receptionist now wired into `/billing`, `/billing/:id`, `/billing/new` — Pass 4 P1 #3 resolved.
- Share endpoints (report/phase/journey/portal/booking v1+v2/companion) all functional with token validation + audit.
- Asset dedup service (`uploadAsset` + `linkAssetTo`) shipped and all major uploaders migrated (PlanEditor, CaseSubmission, QuickCapture, AlignerManage, PatientPortal, VoiceClinicalCapture, CaseItemEditor).
- HtmlDocFrame 2026-06-04 fix verified — reports render directly.

## Remaining items (recommended, none are launch blockers)

### P1 — Pre-launch nice-to-have

1. **Appointment timezone safety.** `AppointmentCalendar` still uses local `new Date()` + `format(d,'yyyy-MM-dd')`. Safe for single-TZ deployment today; will produce off-by-one bugs the moment a clinic crosses TZs. Wrap with `date-fns-tz` and add IANA TZ to `settings_entities`.
2. **Dummy legacy users.** 12 `@dummy.local` invoice owners still cannot sign in. Replace emails via Team Management before any of those accounts need access.
3. **Asset dedup backfill.** Pre-existing duplicate `assets` rows remain (new uploads are deduped). One-shot admin task: fetch bytes for legacy rows, rehash, repoint `asset_links`, soft-delete extras.

### P2 — Post-launch backlog

4. **~190 uncapped Supabase selects** flagged by `lint-uncapped-queries.mjs`. None on hot list pages without an `.eq()` scope, so the 1000-row default protects us. Incremental `.limit()` rollout.
5. **Orphan page files**: `src/pages/PatientPortal.tsx` and `src/pages/CommandCenter.tsx` are not routed (app uses `PatientPortalPublic` and `CommandHub`). Delete to drop bundle weight + confusion.
6. **FAB registry coverage**: Production, Inventory, CRM, Billing list pages still don't register contextual quick actions. Pure additive `useRegisterFab` calls.
7. **Knowledge service** (`src/services/knowledge.ts`) still self-described as "M1 stub". Raise priority only if agentic search is user-facing in production.
8. **MFA for admin users** — recommended hardening, not enabled.
9. **Quarterly `supabase--linter` run** — schedule a recurring review of the 47 accepted `SECURITY DEFINER` warnings (intentional RPC helpers).

### Accepted risks (already documented)

- 47 `SECURITY DEFINER` linter warnings — intentional RPCs (`has_role`, `can_access_patient`, `get_my_inbox`, etc.).
- `patient-portal-photos` + `branding` buckets public (listing blocked, only direct path access).
- `pg_net` stays in `public` schema (Supabase requirement).

## Pre-launch checklist

- [ ] Decide on TZ handling (item 1) — defer if single-TZ deployment.
- [ ] Replace 12 dummy legacy user emails (item 2).
- [ ] Run handoff checklist in `docs/handoff.md` (branding, domain env, smoke test).
- [ ] Run `e2e-lifecycle-harness` edge function — confirm `{ ok: true }`.
- [ ] Manual smoke walk per role using a real session (admin/doctor/designer/accounts/clinic/patient).

## Recommendation

Proceed to launch. Address P1 items #1 and #2 if their conditions apply to your go-live scope (multi-TZ, legacy users needing sign-in). Everything else is incremental polish.
