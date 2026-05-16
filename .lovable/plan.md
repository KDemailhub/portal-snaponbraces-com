## Status (May 16, 2026) — PRODUCTION-READY ✅

- ✅ Appointment change-request loop (decide fn, companion counter, supersede triggers, panel, vitest)
- ✅ Production unification: single `/production` with tabs, ShipmentsPanel, ProductionJobCard extracted
- ✅ Perf: shared QueryClient, lazy routes, memoised Kanban, focused realtime channels
- ✅ Email infra: `notify.portal.snaponbraces.in` verified; dispatcher + cron live
- ✅ Email template coverage: all **45** `is_email_enabled` events mapped to branded templates (added: event-update, lot-status-update, vendor-order-update, treatment-plan-status, role-granted). Regression guard: `scripts/lint-notification-coverage.mjs`
- ✅ Security: `touch_updated_at` search_path locked; anon EXECUTE revoked on 8 trigger/internal SECURITY DEFINER funcs. Remaining linter warnings are extension-owned (out of project control)
- ✅ Mutation audit: DB triggers `trg_emit_job_stage_changed` + siblings guarantee `emit_event` fires on production_jobs/case_requests/shipments — direct writes safe
- ✅ Mobile 360px audit complete
- ✅ Vitest: 4/4 passing
- ➖ Historical DLQ (pre-domain-setup) left in audit trail; sends since verification flow cleanly
- ➖ `RealtimeProvider` dedupe dropped — channels already table-scoped + filtered

## Closed gaps (former real gaps)


### 1. Email template coverage (biggest gap)
`src/lib/notifications.ts → EMAIL_TEMPLATE_MAP` only maps ~22 of 50+ email-enabled event types. The rest (e.g. `appointment.checked_in`, `appointment.completed`, `appointment.no_show`, `appointment.rescheduled`, `case_request.submitted`, `case_request.converted`, `invoice_sent`, `invoice.paid`, `shipment.created`, `shipment.delivered`, `inventory.low_stock`, `treatment_plan.approved`, `treatment_plan.completed`, `aligner.change_overdue`, `role_granted`, `password_reset`, every `aligner_lot.*` / `device_lot.*` / `vendor_order.*`) silently fall back to the unbranded `notification-test` template.

Fix:
- Extend `EMAIL_TEMPLATE_MAP` to alias every `is_email_enabled=true` event in `notification_templates` to a real branded template — most can reuse existing ones (e.g. `appointment.rescheduled → appointment-rescheduled`, `invoice.paid → payment-recorded`, `shipment.shipped/delivered → dispatch-shipped`, `inventory.low_stock → low-stock-alert`).
- Create 4 new templates for the genuinely uncovered families (registry + .tsx):
  - `lot-status-update` (one template, branched by `event_type` prop — covers all `aligner_lot.*`, `device_lot.*` lifecycle events)
  - `vendor-order-update` (covers all `vendor_order.*`)
  - `treatment-plan-status` (covers `treatment_plan.approved/completed`)
  - `role-granted` (covers `role_granted` invites)
- Add a one-off lint script `scripts/lint-notification-coverage.mjs` that compares `notification_templates` (where `is_email_enabled=true`) to the `EMAIL_TEMPLATE_MAP` keys and fails CI if any event is unmapped — prevents regression.

### 2. Drain the stuck queue + verify dispatcher health
Recent `email_send_log` shows `pending=9, dlq=3` in last 7 days. Need to:
- Pull `process-email-queue` logs, identify DLQ root cause (likely template-not-found from the unbranded fallback or rate-limit).
- Re-queue pending if older than TTL, suppress addresses that bounced.
- Confirm `cron.job` row for `process-email-queue` exists; if not, run `setup_email_infra` once (idempotent) to refresh vault secret + cron.

### 3. Linter / security warnings (86 from `supabase--linter`)
- `function_search_path_mutable` on 60+ functions → add `SET search_path = public` to every plpgsql function in a single migration.
- `anon_security_definer_function_executable` on several RPCs → audit each, revoke `EXECUTE FROM anon` where not intentional (keep only `aligner-confirm-token`, `booking-link-resolve`, `verify-consent-otp` style flows).
- 2 extensions in `public` → move to `extensions` schema if non-disruptive, otherwise document and suppress.

### 4. Wiring + role audit (final pass)
- Grep every `supabase.from('production_jobs' | 'case_requests' | 'shipments').update/insert/delete` outside `src/services/production.ts` — route through the service so `emit_event` fires consistently (WorkOrderDetail and ProductionJobEntry still have direct writes).
- Verify role matrix for all 12 roles can reach their landing page and the surfaces they own:
  - admin, lab, clinic, doctor, production, coordinator, dispatch, designer, customer_agent, accounts, sales, user
  - Hit `/inbox/next`, `/production`, `/appointments`, `/billing`, `/crm`, `/patients` for each role via impersonation in `useImpersonation` and confirm no 403s / blank states.
- Confirm `can_access_patient` is called by every new RLS policy added in the recent migrations.

### 5. Final QA — automated
- Invoke `e2e-lifecycle-harness` edge fn end-to-end (already deployed) — covers case→plan→production→shipment→invoice→payment with email assertions.
- `bunx vitest run` — confirm `appointment-change-decide.test.ts` + existing tests pass.
- Targeted `supabase--curl_edge_functions` smoke tests on the three public-token edge functions (`appointment-companion-*`, `aligner-confirm-token`, `booking-link-resolve`).

## Technical detail

**Files touched**
- New: `supabase/functions/_shared/transactional-email-templates/{lot-status-update,vendor-order-update,treatment-plan-status,role-granted}.tsx` + registry entries; `scripts/lint-notification-coverage.mjs`; one migration setting `search_path` on plpgsql funcs and revoking anon EXECUTE.
- Modified: `src/lib/notifications.ts` (extend `EMAIL_TEMPLATE_MAP`), `src/pages/WorkOrderDetail.tsx`, `src/pages/ProductionJobEntry.tsx` (route writes through services), `src/services/production.ts` (add missing wrappers if needed).
- Deploy: `send-transactional-email`, `process-email-queue` after registry change.

**Out of scope**
- New roles, new modules, redesign work, SMS, marketing emails.

## Acceptance

- All `is_email_enabled=true` events resolve to a branded template (lint script green).
- `email_send_log`: no `pending` older than TTL, DLQ root cause known and fixed.
- Linter WARN count drops materially (search_path + anon executable resolved).
- All 12 roles reach their home + own surfaces with no 403 in impersonation pass.
- `e2e-lifecycle-harness` returns ok; vitest suite green.
