
# Production-Readiness & Cost-Optimization Plan

Goal: keep the app fast, stable, and cheap on Lovable Cloud (Supabase + edge functions + Lovable AI) without changing product behavior. Work is grouped by what actually drives your bill: **AI tokens, edge invocations, DB egress/CPU, realtime, storage**.

---

## 1. Lovable AI cost guardrails (biggest spend risk)

Today ~10 functions call `LOVABLE_API_KEY` (clinical parser, voice extract, KB ingest/query, classify-intent, auto-tag-image, pulse monitor, capture review, admin handbook, ai-clinical-notes).

- **Model tiering**: default everything to `google/gemini-2.5-flash-lite` (cheapest). Reserve `gemini-2.5-pro` / `gpt-5` only for the clinical PDF parser and KB ingest where quality matters. Add a single `pickModel(intent)` helper in `supabase/functions/_shared/`.
- **Per-user + per-day token cap**: new `ai_usage` table (user_id, day, tokens, cost_cents). Every AI edge function increments it and refuses calls past a configurable daily cap (default 50k tokens/user/day, admin-overridable).
- **Prompt hygiene**: cap input size (truncate transcripts/PDFs > 30k chars), strip base64 images before logging, drop few-shot examples that aren't moving accuracy.
- **Response caching**: hash(prompt+model) → `ai_cache` table with 7-day TTL for deterministic calls (classify-intent, auto-tag-image, KB query for identical questions).
- **Kill the pulse monitor cron** if it's running more than every 15 min; switch to on-demand or hourly.

Expected impact: 60–80% reduction in AI spend.

---

## 2. Edge-function invocation reduction

- **Audit cron jobs**: list all `pg_cron` schedules, kill anything sub-minute, batch hourly jobs.
- **Debounce client triggers**: `event-dispatcher`, `agent-pulse-monitor`, `ai-capture-review` should never fire on every keystroke. Add 2s client-side debounce + server-side idempotency key dedup (5-min window).
- **Consolidate health-check**: one `/health` ping per minute max, not per page load.
- **Realtime channels**: `useRealtimePatient` subscribes to 10 tables per patient. Consolidate by switching low-frequency tables (clinical_findings, clinical_notes, procedure_records) to react-query polling on focus only, keep realtime for chat/appointments/jobs/invoices.

Expected impact: 40–60% reduction in function invocations.

---

## 3. Database CPU & egress

- **Enforce `capped()` everywhere**: `src/lib/query-cap.ts` already exists. Add ESLint rule + a CI script (`scripts/lint-uncapped-queries.mjs`) that fails build on `.from(...).select(...)` without `.limit()` or `capped()`.
- **Add missing indexes** (verified via `supabase--linter`): patient_id FKs on `phases`, `clinical_findings`, `procedure_records`, `invoices`, `production_jobs`, `appointments`, `tasks`, `shipments`, `patient_notes`. Composite `(patient_id, created_at desc)` for timeline queries.
- **Materialized views** for heavy aggregates: dashboard counts, vendor performance, financial dashboard — refresh every 5 min via cron instead of recomputing per page load.
- **Drop unused columns/tables** flagged in `docs/production-readiness-report.md`.
- **RLS perf**: replace any `auth.uid()` in WHERE with `(select auth.uid())` — Postgres caches the subselect once per query.
- **Connection pooling**: confirm pgbouncer transaction mode is on (default in Lovable Cloud). Verify via `supabase--db_health`.

Expected impact: lower DB compute tier viable longer; ~50% less egress.

---

## 4. Frontend perf (free wins, no infra cost)

- **Route-level code splitting**: convert pages in `src/App.tsx` to `React.lazy()` — currently most pages bundled eagerly.
- **React Query defaults**: `staleTime: 30s`, `gcTime: 5min`, `refetchOnWindowFocus: false` globally; opt-in per query that needs freshness.
- **Image pipeline**: add `vite-imagetools`, serve AVIF/WebP, lazy-load below-fold images, set explicit width/height to fix CLS.
- **Prefetch** (`src/lib/prefetch.ts`) already exists — wire to row hover on list pages.
- **Bundle audit**: run `vite build --report`, remove dupes (likely lodash + date-fns full imports).

---

## 5. Storage cost

- **Image compression at upload**: client-side resize > 2000px → 2000px, JPEG q80, before upload. Saves 70%+ on patient photos.
- **Lifecycle rules**: auto-delete `temp/`, `voice-recordings/` after 30 days via daily cron.
- **Signed-URL caching**: `useAssetUrl` should cache URLs for their full TTL, not refetch.

---

## 6. Observability & alerting (so you catch a leak before the bill)

- **Daily cost digest email** to `inkd@kdx.8shield.net`: AI tokens used, top 5 functions by invocation, top 5 tables by row count growth, storage size delta. Built as a cron'd edge function using existing Resend setup.
- **`ai_usage` dashboard page** in `/admin/health`: per-user/per-day token chart.
- **Slow-query log review**: weekly check via `supabase--db_health`.
- **Sentry or PostHog** for frontend errors (optional, free tier).

---

## 7. Production readiness checklist

- Verify all RLS policies (`supabase--linter` + manual review of `user_roles`, `patients`, `invoices`).
- Confirm `verify_jwt` settings on every edge function (public ones: booking, share-link, unsubscribe; rest require auth).
- Backups: Lovable Cloud auto-snapshots daily — confirm retention in Backend settings.
- Custom domain `portal.snaponbraces.in` SSL cert auto-renews — verify.
- Rate-limit helper (`_shared/rate-limit.ts`) is already wired — audit which sensitive functions use it (`create-user`, `manage-user`, `send-consent-otp`, all AI functions should).
- Error boundaries on every top-level route.
- `robots.txt` + sitemap if SEO matters for marketing pages.

---

## Execution order (when you switch to build mode)

1. **Phase A — Cost guardrails (1 session)**: `ai_usage` table + cap, model-tiering helper, kill aggressive crons, add `ai_cache`.
2. **Phase B — DB hardening (1 session)**: indexes migration, ESLint rule for uncapped queries, materialized views for dashboards.
3. **Phase C — Frontend perf (1 session)**: route splitting, React Query defaults, image pipeline.
4. **Phase D — Observability (1 session)**: daily cost digest email, admin AI usage dashboard.
5. **Phase E — Polish**: storage compression, lifecycle rules, error boundaries, final linter pass.

Each phase is independently shippable. After Phase A alone you should see a noticeable drop in Cloud usage.

---

## Technical notes

- Lovable Cloud compute is sized in **Backend → Advanced settings**; don't upgrade until Phase A+B are done — most slowness is query/code, not compute.
- `LOVABLE_API_KEY` is auto-managed; never expose to client.
- Realtime quota: Lovable Cloud counts concurrent connections + messages — consolidating channels directly reduces this.
- `supabase--cloud_status` and `supabase--db_health` are the diagnostic tools to run before/after each phase.

Tell me which phase you want to start with (recommend **A**), or "all" to proceed sequentially.
