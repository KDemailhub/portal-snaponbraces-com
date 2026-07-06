# Workspace handoff checklist

Run through this before / after transferring the project to a new workspace
or rebranding for a new clinic.

## 1. Branding & domain

- [ ] In **Settings → Branding & watermark**, update:
  - Logo
  - Watermark text (the new brand name)
  - "Allow companion download" toggle
- [ ] Update `VITE_PUBLIC_SHARE_BASE_URL` in the new workspace's `.env` to
      the new custom domain (e.g. `https://portal.newclinic.com`). All share
      URLs (companion `/p/<token>`, journey, phase, plan, report) read from
      this single env var.
- [ ] Re-issue QR stickers / printed cards if the domain changed.

## 2. Cloud (database / storage) keys

- [ ] After transfer, the new workspace owns a fresh Lovable Cloud project.
      `src/integrations/supabase/client.ts` and `.env` are regenerated
      automatically — do not edit them.
- [ ] Rotate any secrets stored in the previous workspace's Secrets store
      and re-add them to the new one (Lovable AI gateway key and any
      third-party API keys the app uses). See `Settings → Cloud → Secrets`.

## 3. Email infrastructure

- [ ] Confirm the new app-email sending domain (previously
      `info.inkd.snaponbraces.com`) is verified in Lovable Cloud → Emails.
      Lovable manages SPF / DKIM / DMARC automatically via NS delegation —
      see `docs/email-domain-handover.md` for the exact steps.
- [ ] Update the sender constants at the top of
      `supabase/functions/auth-email-hook/index.ts` and
      `supabase/functions/send-transactional-email/index.ts` if the sending
      domain changed, then redeploy those two edge functions.
- [ ] In **Cloud → Auth → Email templates**, re-verify magic link / invite
      / password reset templates render with the new brand.
- [ ] Trigger `process-email-queue` once manually after the swap to flush
      any in-flight messages.

## 4. Smoke test

- [ ] Sign in as admin, mint a companion link, open it on a phone — verify
      watermark + download policy apply.
- [ ] Open a `/journey/<token>` and `/report/<token>` link — same.
- [ ] Send a test notification — confirm email arrives from the new
      sending domain and links land on the new custom domain.
- [ ] Run `e2e-lifecycle-harness` edge function and check it returns
      `{ ok: true }`.

## 5. Cleanup

- [ ] Revoke any active share tokens that should not carry over.
- [ ] Archive demo / test patients seeded under the previous brand.

## 6. Production readiness baseline (Wave 7 — 2026-05-23)

Verified before go-live:
- TypeScript build: 0 errors.
- ESLint + project-surface linter + notification-coverage linter: clean.
- Dependency scan: 0 high/critical CVEs.
- Supabase linter: 54 warnings, all allow-listed (RPCs exposed by design, `pg_trgm`/`pg_net` extensions, public `branding` bucket).
- DB integrity (FK orphan audit): 0 orphans across invoices, production_jobs, receipts, appointments, phases, journey_steps.
- Console: 0 stray `console.log` in `src/`; React Router v7 future flags enabled.
- Security: HIBP ON, public signup OFF, anon auth OFF, email auto-confirm OFF, storage tightened, edge fns Zod-validated + rate-limited.
- Realtime channels: all clean up on unmount.
- ErrorBoundary + RouteErrorBoundary in place at app + route level.

Deferred (need a live user session):
- Browser-tool runtime smoke walk per role (admin/doctor/designer/etc.).
- Cursor pagination on list pages — only adopt when `[query-cap]` dev warning fires.

## Two clinical flows (express vs plan-driven)

The clinical surface intentionally supports two parallel UX paths so both
walk-ins and multi-visit cases feel natural. Both write to the same tables
(`procedure_records`, `invoices`) and obey the same RBAC + RLS — only the
entry points differ.

### Express flow (walk-in / single visit)
1. Appointment row → **Quick proc** button (waiting room + today's list).
2. `QuickProcedureDialog` opens: live-search the procedure preset, optional
   teeth/qty/fee/note. One of:
   - **Done** — inserts `procedure_records` (status=completed, billing_status=unbilled).
   - **Done & send to reception** — same insert + navigates to
     `/billing/new?...&awaitingReception=1` with the line pre-filled.
3. Reception sees the draft in **Billing → Awaiting reception** (sidebar
   badge `awaitingReceptionCount`).

### Plan-driven flow (ortho / multi-visit / consents / lab handoff)
1. Appointment → patient → **Clinical Workflow** tab.
2. Findings → Plans → Procedure Execution → Ledger, with tooth-chart sync,
   Voice-to-Clinical, consents, phases, and treatment-plan options.
3. **Generate Invoice** batches all unbilled completed procedures and
   forwards them to reception via the same `awaitingReception=1` contract.
4. New per-row **Send to reception** button forwards just one line when
   reception bills as procedures are completed.

### Same insert path, no duplication
Both flows go through identical column writes on `procedure_records` and
identical URL contract for invoice prefill, so realtime, edit_history,
notifications, RBAC and `awaiting_reception` filtering work uniformly.
