
# Full Application Production-Readiness Audit

Goal: systematically walk every module, sub-module, preset, role, and integration to confirm production readiness — or surface exactly what blocks it and how to fix it. Output is a single consolidated report in `docs/production-readiness-report.md` (updated) plus a prioritized fix backlog. No feature behavior changes during audit; only fixes for confirmed bugs/gaps get scheduled as follow-ups.

## Audit Method (per area)

For each area I will check:
1. **Wiring** — routes mounted, nav entry exists, RBAC gate correct, links from related modules work both ways.
2. **Data path** — RLS + GRANTs, query keys, realtime subscriptions, no N+1, query cap respected.
3. **UX** — empty state, loading, error, mobile viewport, keyboard nav, dead buttons.
4. **Events** — notifications/emails/audit/state-change fire with correct placeholders and recipients.
5. **Permissions** — each role sees only what it should; impersonation parity.
6. **Logs** — edge function recent errors, console errors on the route.

Findings classified: ✅ ready · ⚠️ minor (ship-ok) · ❌ blocker.

## Scope — Every Area

**Core platform**
- Auth (email+password, Google, reset, invite, impersonation, expiry)
- RBAC: 13 roles × permissions matrix, role_permissions seeding, user_permission_overrides, has_permission RPC parity with usePermissions
- User & team management, assignments (clinic/doctor/lab/company/patient), company-first scoping
- Settings, presets (14 tag presets, expense items, request types, templates)
- Audit logs, archives, data quality, exports, share audit, health, automation, critical transitions

**Clinical / Project spine** (patient_id = project id)
- Patient/Project detail, clinical notes, findings, procedures, consents (incl. OTP), treatment plans, phases, journeys, journey steps
- AI clinical parser (Gemini), voice intake, ai-capture-review
- Aligner module + confirm token + lots
- Case submission, case requests, submitted cases, case conversion → production
- Plan editor, share links (public plan/phase/journey views), journey view

**Production / Dispatch / Inventory**
- Production module (List + Kanban + Stage Strip + Execution Lifecycle)
- Production job entry, work order detail, dispatch dashboard
- Universal device lots, vendor orders, vendor performance
- Inventory module

**Appointments**
- Calendar, public booking v1/v2, booking-link generate/resolve, booking-request submit/decide
- Companion link: request, mint, counter-respond, change-request loop (approve/reject/leave/propose-new)
- Timezone handling end-to-end, kiosk check-in, reminders

**Communications**
- Global hub + plan-scoped chat (dual chat)
- Notifications (templates, placeholders {{...}} and {...}, fallback body, patient-name enrichment), notification settings, inbox, inbox/all, inbox/next, get_my_inbox RPC
- Emails: domain `info.inkd.snaponbraces.com`, queue, process-email-queue cron, auth-email-hook, send-transactional-email, suppression/unsubscribe
- Event dispatcher, event triggers, proactive nudge, action center

**CRM / Network / Graph**
- CRM Hub, Case Graph, Case Network, Global Network, Graph Index, relational nav, entity_links

**Knowledge / AI / Tools**
- Knowledge base (kb-ingest, kb-query), admin knowledge base, build-admin-handbook
- Tools library + tool viewer + get-tool-asset
- Voice (transcribe-audio, extract-clinical-from-voice, extract-case-from-voice)
- Classify-intent, intent registry/chips, command center, command hub, quick captures, FAB registry

**Assets / Media**
- Global assets, asset policy (view/download/watermark), get-signed-asset, get-companion-asset-url, auto-tag-image, media utils

**Financial**
- Billing (view-only default, print engine, credit tracking), invoices, expenses, receipts, financial dashboard, patient ledger, money/lot financials

**Kanban / Workflow**
- Global Kanban, doctor-specific filtering, SLA tracking, kanban-transfer, workflow lanes

**Dashboards & Role homes**
- Dashboard, ClientDashboard, DoctorDashboard, UserDashboard, ProductionDashboard, DispatchDashboard, FinancialDashboard, Analytics, RoleHome

**Admin surfaces**
- AdminActivate, AdminArchives, AdminAutomation, AdminCriticalTransitions, AdminDataQuality, AdminExports, AdminHealth, AdminKnowledgeBase, AdminPermissionsMatrix, AdminRolePermissions, AdminShareAudit, AdminVisualGuides, agent-pulse-monitor

**Cross-cutting**
- Chip navigation, recently viewed, open tabs, document title, module accent, view projection, connection status, realtime patient
- Project surface registry, route resolver, route target hint, query keys, query cap, prefetch
- Lint scripts (notification coverage, project surfaces)

## Technical Method

```text
1. Static sweep
   - rg for: TODO/FIXME, "coming soon", dead onClick, unused routes, orphaned components
   - lint-notification-coverage.mjs + lint-project-surfaces.mjs
   - supabase--linter for DB warnings
   - dependency_scan for vuln high/critical
2. DB sweep (read-only)
   - All public tables: RLS enabled? GRANTs present? policies sane?
   - role_permissions row counts per role vs PERMISSION_RESOURCES registry
   - notification_templates: every eventType used in code has a row
   - cron.job: process-email-queue active
   - email_send_log recent failures
3. Edge function sweep
   - List functions, last 24h logs per function for errors
   - Confirm verify_jwt setting matches usage
4. Runtime sweep per role
   - Impersonate each of 13 roles → walk each top-level nav → screenshot first paint, check console errors
   - Booking link end-to-end (public + companion)
   - Notification + email roundtrip on appointment_created
5. Produce report
   - Per-area row: status, evidence, blockers, fix
   - Top-10 blockers prioritized
   - Quick-win list (≤30 min fixes)
```

## Deliverables

1. **`docs/production-readiness-report.md`** — full matrix, per-area findings, evidence links (file:line, log refs, query results).
2. **Prioritized blocker list** at top of report (P0 ship-blockers, P1 should-fix, P2 polish).
3. **Task tracker entries** created for every P0/P1 so we can execute fixes in follow-up build turns.
4. No code/schema changes in this pass — pure audit. Fixes happen in follow-up turns scoped to the blockers you approve.

## Time / Cost Note

This is a large sweep. To stay efficient I will spawn parallel sub-agents per area cluster (Auth/RBAC, Clinical, Production, Appointments, Communications, CRM, Knowledge/AI, Assets, Financial, Admin, Cross-cutting) and merge their findings. Expect the audit pass to take 1 long turn; fixes follow in separate, approved turns.

## What I need from you

Confirm:
- (a) **Scope of fixes in this turn**: audit-only and report (recommended), OR audit + auto-fix P0 blockers in same turn.
- (b) **Anything to explicitly skip** (e.g., don't touch billing, don't change RLS without review).
- (c) **Anything to add** beyond the list above.
