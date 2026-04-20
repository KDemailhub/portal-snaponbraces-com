
The user wants two things:

1. **Cross-app live search / context-chip navigator** in the Command Hub corner — fast, no AI on every keystroke, available across modules for relational jumping.
2. **Aligner Monitoring Skill** — full lifecycle: doctor voice setup → autonomous daily check → patient one-click email confirm → patient hub pulse → late-confirm alert to doctor → progress ring UI. Plus a "design lab" variant pulling aligner counts from feasibility, with backtrack support and message→chat integration.

Plus they ask me to advise improvements for a "smooth, glitch-free" experience.

I'll explore the existing pieces (CommandPalette, ScheduleWidget, feasibility data, plan editor, RelationalNav, Resend availability, Patient Portal) just enough to confirm reuse before planning.

Let me peek at a few key files quickly.
<lov-tool-use id="toolu_vrtx_0181yzfeJqSDL7Ne39Sw4Lzp" name="code--view" integration-id="code" data="{\"file_path\": \"src/components/CommandPalette.tsx\", \"lines\": \"1-60\"}">
</lov-tool-use>

<lov-tool-use id="toolu_vrtx_015Hjptwt8Qb8rXguxpiVcWY" name="code--view" integration-id="code" data="{\"file_path\": \"src/pages/PatientPortal.tsx\", \"lines\": \"1-40\"}">
</lov-tool-use>

<lov-tool-use id="toolu_vrtx_012yhmprph6wuiqYrGABJMCC" name="code--search_files" integration-id="code" data="{\"query\": \"feasibility.*aligner|upper_aligners|lower_aligners|aligner_count\", \"include_patterns\": \"src/**/*.ts,src/**/*.tsx\"}">
</lov-tool-use>

<lov-tool-use id="toolu_vrtx_018qFNKVmeK1eug4TdVNzfec" name="code--search_files" integration-id="code" data="{\"query\": \"aligner|upper_arch|lower_arch\", \"include_patterns\": \"src/**/*.ts,src/**/*.tsx\"}">
</lov-tool-use>

<lov-tool-use id="toolu_vrtx_017HBxzpMmheens3gDF6AMnC" name="code--view" integration-id="code" data="{\"file_path\": \"src/components/CommandPalette.tsx\", \"lines\": \"1-80\"}">
</lov-tool-use>

<lov-tool-use id="toolu_vrtx_013w7efvmkyxYZCxt8qEZ4y8" name="code--search_files" integration-id="code" data="{\"query\": \"resend|RESEND_API_KEY\", \"include_patterns\": \"supabase/**,src/**\"}">
</lov-tool-use>
I have enough context. Resend isn't yet wired; Lovable's email infrastructure should be used. Feasibility already has `upper/lowerAlignersCount`. CommandPalette already does cross-app live search via ⌘K — I can reuse and embed it.

<lov-plan>
# Plan: Aligner Monitoring Skill + Persistent Mini-Hub (Cross-App Context Navigation)

## Part A — Cross-app live search ("Mini Command Pill") without slowing the app

**Reuse, don't rebuild.** `CommandPalette.tsx` (cmdk, ⌘K) already does live cross-entity search. The Intent Bar should NOT classify on every keystroke (that wastes Flash tokens and feels laggy). Two changes:

1. **Split typing modes in `IntentBar`**:
   - `<3 chars` → no AI call, just show recent intents.
   - `3+ chars` → live local search via cmdk (patients, invoices, jobs, notes, findings) + role chips. **No edge function call.**
   - Trailing `?` or click "Ask AI" or `Enter` → only then call `classify-intent`. This kills the 700ms auto-classify spam.
2. **`<MiniHubPill />` global component** — a small floating pill (bottom-right, 280px, glassmorphic) mounted in `Layout.tsx`. Click or press `⌘J` to expand into the same cmdk search + last 3 context chips for the current route's entity (e.g. on `/patients/:id` shows: Plans · Invoices · Jobs · Messages). One-tap relational nav. Hidden on `/command` (already there), `/auth`, public share routes.

**Performance guarantees**
- All searches debounced 250ms, capped to 5 results per entity, indexed columns only.
- Mini-Hub uses React.lazy + IntersectionObserver — bundle only loads on first open.
- React Query with 30s stale time on entity lookups (no refetch on focus).
- AI classification only on explicit submit. Result: zero idle network traffic.

## Part B — Aligner Monitoring Skill (full feature)

### B1. Schema (one migration, additive)
- `aligner_treatments` — `id, patient_id, plan_id?, arch ('upper'|'lower'|'both'), total_aligners, current_aligner_number, start_date, days_per_aligner, status ('active'|'paused'|'completed'|'cancelled'), source ('manual'|'plan_feasibility'|'voice'), created_by, created_at, updated_at`. Unique partial index `(patient_id, arch) WHERE status='active'`.
- `aligner_changes` — `id, treatment_id, aligner_number, due_date, confirmed_at?, confirmed_via ('email'|'portal'|'doctor'), notes`. Pre-populated for the full series at treatment creation.
- `aligner_confirm_tokens` — `token (uuid), treatment_id, aligner_number, expires_at, used_at?` for one-click email confirm without login.
- RLS: doctor/admin/clinical roles read-write via `can_access_patient`; patient role read-only on own treatments via `patients.user_id`.

### B2. Doctor Fluidic UI (extends existing hub)
- New intent `start_aligner_treatment` in `classify-intent` schema; entities: `patient_name, total_aligners, days_per_aligner, arch?, start_date?`.
- New widget `src/components/hub/AlignerStartWidget.tsx` (registered in `intent-registry.ts`) — projects with parsed entities, resolves patient, shows Treatment Timeline preview (circular progress ring + per-aligner due dates), confirms → writes via `services/clinical.ts` with conflict check (no other active treatment for same arch).
- Auto-fill from feasibility: when `plan_id` provided, prefill `total_aligners` from `upperAlignersCount` / `lowerAlignersCount`.

### B3. Autonomous Loop (extends existing pulse monitor)
- Add `aligner_due_check` job to `agent-pulse-monitor` cron (already runs every 5 min — change to daily-aligned tick that fires once/day at 8 AM IST for aligners).
- For each due `aligner_changes` row: enqueue Lovable transactional email via `send-transactional-email` with template `aligner-change-due` (one-click "Confirm" link → `/aligner-confirm?token=...`).
- 2-day grace check: if `due_date < now() - 2 days` AND not confirmed → write `agent_alerts` row (severity=warning, role_target='doctor') for follow-up call. Surfaces as glowing chip in Doctor's hub.

### B4. Confirm-without-login flow
- Edge fn `aligner-confirm-token` (verify_jwt=false): GET validates, POST consumes token → increments `current_aligner_number`, marks `aligner_changes.confirmed_at`. If patient back-tracks (clicks older aligner number) or confirms early/late, accept and re-baseline future due dates by `days_per_aligner` from the new confirmation date. Constraint: only `current ± 1` confirmable from email/portal (prevents skipping multiple).
- Public page `/aligner-confirm` (no auth): shows aligner #, date, two buttons "Yes, I changed today" / "I changed on a different date" (date picker). Updates DB and shows success.

### B5. Patient Fluidic UI
- Patient role variant of `IntentBar` (already supports role-scoped chips). Add chip when due exists today/overdue: `Time to change to Aligner #X — Did you do it?` glowing via existing `useProactiveNudge` (extend hook to query `aligner_changes` for patient).
- Patient hub widget `AlignerProgressWidget.tsx`: circular ring (`Progress` + SVG arc), shows current/total, next due date, "Confirm change" button, "Send message to doctor" button.

### B6. Messaging integration
- "Send message to doctor" creates a thread in existing `messages` table with subject `Aligner #X — [Patient]` AND triggers transactional email via `send-transactional-email` to assigned doctor. Thread auto-tagged with `treatment_id` so Doctor sees it in Communication Hub filtered.

### B7. Visual cues (reuse existing primitives)
- Circular Progress Ring component `src/components/aligner/AlignerProgressRing.tsx` (SVG, semantic colors: primary for on-track, warning for due today, destructive for overdue).
- Mounted in: PatientDetail header (when active treatment exists), Doctor Command Hub (per-patient mini-rings on overdue chip click), Patient Portal landing.
- All driven by semantic tokens — no new colors.

## Part C — Email infrastructure (Lovable-managed, not Resend)

Project has no email domain configured yet. Lovable Cloud + Lovable Email is the right path (built-in queue, retries, suppression, unsubscribe — all required for clinical reliability). Resend would require manual domain setup, no queue, no retry safety.

**One-time setup needed (user action):**
1. Configure email sender domain (subdomain of `snaponbraces.in`, e.g. `notify.snaponbraces.in`).
2. Wait for DNS verification (can scaffold templates immediately, sending starts after verify).

After domain is configured I'll:
- Set up email infrastructure (queues, cron, suppression).
- Scaffold transactional email function.
- Add `aligner-change-due` and `aligner-overdue-doctor-alert` templates branded to match existing Snaponbraces emails.

If you'd rather use Resend, I'll respect that — but will flag that it loses queue/retry/suppression and we'll roll our own minimal version.

## Part D — Stability & responsiveness guardrails (your "smooth, glitch-free" ask)

1. **No new global polling.** Realtime subscriptions only for `agent_alerts` and `aligner_changes` (already-cheap channels), filtered by `user_id`/`patient_id`.
2. **Index everything queried.** Migration adds indexes on: `aligner_changes(due_date, confirmed_at)`, `aligner_treatments(patient_id, status)`, `aligner_confirm_tokens(token)`.
3. **AI cost ceiling.** All new AI calls = `gemini-2.5-flash` only. Intent classification only on explicit submit. Knowledge queries debounced + cached 60s by hash.
4. **Lazy routes.** `/command`, `/agent/ingest`, `/aligner-confirm`, patient portal aligner widget — all `React.lazy`.
5. **ErrorBoundary around every projected widget** so a broken widget never kills the hub.
6. **Idempotent writes.** Every email send + every cron alert keyed by `(treatment_id, aligner_number, kind)` to prevent duplicates if cron retries.
7. **Patient back-track integrity.** When confirming a different aligner number, recompute future `aligner_changes.due_date` in a single SQL function (`reschedule_aligner_series`) inside a transaction — no race conditions.

## Part E — My own additions (recommended, low-cost)

- **"Today" peek in Mini Hub** — a single line of next/overdue items for the role, generated from `agent_alerts` (no extra queries).
- **Voice playback of due reminders** for elderly patients via Web Speech `speechSynthesis` (free, on-device).
- **Photo upload at confirm** — optional camera prompt on `/aligner-confirm` ("Snap a photo of the new aligner in place"); stored in existing `kb-assets` bucket and linked to `aligner_changes.notes_media`. Doctor sees thumbnail in alert chip.
- **Compliance score** per patient: % aligners confirmed within ±1 day of due date — surfaced as a small badge on PatientDetail header. Pure derived value, no extra writes.
- **Auto-generate plan task** on overdue: existing `tasks` table — agent inserts a `Follow-up call: aligner overdue` task scoped to assigned doctor.

## Files (summary)

**New (12)**
- Migration: `aligner_treatments`, `aligner_changes`, `aligner_confirm_tokens`, indexes, RLS, `reschedule_aligner_series` SQL fn, `app_feature_flags` row `aligner_skill=true`.
- `src/components/hub/AlignerStartWidget.tsx`, `AlignerProgressWidget.tsx`
- `src/components/aligner/AlignerProgressRing.tsx`, `TreatmentTimeline.tsx`
- `src/components/MiniHubPill.tsx`
- `src/pages/AlignerConfirm.tsx` (public)
- `src/services/aligner.ts`
- `supabase/functions/aligner-confirm-token/index.ts`
- Email template `_shared/transactional-email-templates/aligner-change-due.tsx`
- Email template `_shared/transactional-email-templates/aligner-overdue-doctor-alert.tsx`

**Edited (6)**
- `supabase/functions/agent-pulse-monitor/index.ts` (add aligner due-check + overdue alerts)
- `supabase/functions/classify-intent/index.ts` (add `start_aligner_treatment` intent)
- `src/lib/intent-registry.ts`, `src/lib/intent-chips.ts` (register widget + role chips)
- `src/components/hub/IntentBar.tsx` (cmdk live results <3 chars; classify only on submit)
- `src/components/Layout.tsx` (mount `MiniHubPill`)
- `src/hooks/useProactiveNudge.ts` (include aligner due/overdue)
- `src/App.tsx` (route `/aligner-confirm`)

## Acceptance
- Doctor types/says "Start aligners for John Doe, 20 stages, every 14 days" → AlignerStartWidget projects with all fields filled, shows Treatment Timeline ring, save creates 20 `aligner_changes` rows.
- Daily cron: due patients receive a branded email with one-click Confirm button → Confirm increments without login.
- Patient logs in: hub shows glowing "Time to change to Aligner #N" chip + progress ring widget.
- 2-day overdue → Doctor's hub shows red glow chip "John Doe overdue on Aligner #N" + auto follow-up task created.
- Mini Hub Pill visible bottom-right on every authenticated page; ⌘J opens, no AI call until you press Enter.
- No measurable lag: typing in IntentBar = pure local cmdk; idle pages = zero network.

## Open question (one)
Email domain — proceed with Lovable Email (recommended for queue/retry safety) on `notify.snaponbraces.in`, or do you insist on Resend? I'll trigger the domain setup dialog as part of execution if you go with Lovable Email.
