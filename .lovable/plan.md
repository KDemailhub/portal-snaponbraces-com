
The user is asking how the Aligner Skill connects to assignment/RBAC and how the Command Hub becomes a true fluidic cross-app navigator. Two real concerns:

1. **Assignment loop** — today `aligner_treatments` only stores `created_by`. There's no link to which doctor/secondary/coordinator should get reminders, alerts, or messages. Need explicit `primary_doctor_id`, `secondary_user_ids`, `assigned_designer_id`, plus a UI to tag them at start and edit later.
2. **Hub navigation isn't fluidic enough** — IntentBar requires Enter; chips don't search; recent intents tray is small; there's no inline live search of patients/plans/jobs/invoices/messages with one-tap projection. Today users have to use ⌘J MiniHub which opens CommandPalette as a modal.

Plus user wants: backtrack/fast-track UI, communication/asset management from the same widget, completeness pass.

I have enough context already (rich knowledge from previous turns + schema in scope). I'll keep the plan tight.

# Plan: Assignment-Aware Aligner + Truly Fluidic Hub Navigation

## A. Aligner: tag people, not just timelines

### A1. Schema (one additive migration)
Add to `aligner_treatments`:
- `primary_doctor_id uuid` — receives all alerts, default reminder recipient.
- `secondary_user_ids jsonb default '[]'` — coordinators, secondary doctors, customer agents.
- `assigned_designer_id uuid` — production/designer link for stage-specific Rx.
- `recipient_overrides jsonb default '{}'` — per-event routing override (`{ "due": [...], "overdue": [...], "patient_message": [...] }`).
- `notify_patient bool default true`, `notify_doctor bool default true`.

Mirror the dual-ownership model already used in `invoices` so RLS, scoping, and badges work consistently. No new RLS function — reuse `can_access_patient`.

### A2. Tagging UI — extend `AlignerStartWidget`
Add three fields below the timeline preview, all populated from `useUserScope` + `assignee-options.ts`:
- **Primary Doctor** (single, defaults to current user if doctor role, otherwise first doctor on patient).
- **Secondary Team** (multi-select chip picker — coordinators, secondary doctors, customer agents from the patient's circle).
- **Assigned Designer** (optional, only shown if `plan_id` present).

Save flow writes the IDs and emits one `notifications` row per recipient ("You were added to John Doe's aligner plan, 20 stages, every 14 days").

### A3. Manage tab on existing treatment
Open active treatment → new `AlignerManageWidget` projects with three sub-tabs:
1. **Schedule** — list of changes; per-row Confirm / Backtrack / Fast-track / Re-schedule (calls `reschedule_aligner_series` already shipped).
2. **Team** — re-tag primary/secondary/designer; instant audit row.
3. **Messages & Assets** — embed existing `CommunicationHub` filtered by `treatment_id` + `AssetPickerDialog` scoped to patient with `aligner` tag.

### A4. Routing alerts and emails
Update `agent-pulse-monitor` aligner block:
- Due email goes to `primary_doctor_id` + `secondary_user_ids` + patient (controlled by `notify_*` flags).
- Overdue alert (`agent_alerts.role_scope = 'doctor'`) gains `assignee_user_id` column so glow shows ONLY for tagged people, not all doctors.
- Patient → doctor messages auto-CC the secondary team via existing `recipient_ids` array on `communications`.

## B. Make the Command Hub truly fluidic

### B1. Inline live search inside IntentBar (no modal)
Today: typing < 3 chars does nothing useful, ≥ 3 chars only shows recent intents, classification waits for Enter.

Change: as the user types ≥ 2 chars, render a results sheet directly under the bar (cmdk-style, no overlay) with **5 sections**, capped 5 results each, debounced 200ms:
- **Patients** (name / display_id / phone)
- **Plans / Phases**
- **Production jobs**
- **Invoices / receipts**
- **Messages / clinical notes**

Each row = chip with semantic color + relational badges (e.g. patient row shows "3 plans · 1 active aligner · ₹ due"). Click → projects the right widget *without leaving `/command`*. Arrow keys + Enter navigate. AI classification still only fires on `?` suffix or "Ask AI" button — keeping costs down.

### B2. Context chips become live & relational
- Chips now read from `useViewProjection(role)` PLUS the *currently active entity* (last opened patient/plan/job from `useRecentlyViewed`). So clicking a patient chip in results pins it as context, then chips morph to *patient-specific* actions: "Start aligners · New invoice · Message doctor · Add finding · Open journey".
- Glow logic reuses `useProactiveNudge` but filtered by `assignee_user_id` (B-A4) so each user only sees their own nudges.

### B3. Fluidic widget chrome
- Widget stays open as a side rail (right 480px) instead of full-screen card when search is active — search results stay visible on the left so users can chain actions ("open patient → start aligners → add asset → send message") without ever leaving the hub.
- Browser-back closes the rail before navigating away (history.pushState shim).

### B4. MiniHubPill upgrade across the app
Today it just opens CommandPalette modal. Change:
- On non-`/command` routes the pill expands inline (not modal) with the same 5-section live search + the top 3 nudges for that route's entity (e.g. on `/patients/:id`: open aligner manage · new invoice · log finding).
- One-key toggle (`/`) on every page focuses the pill directly — same shortcut as the hub bar so muscle memory is uniform.

### B5. Performance guardrails (kept tight)
- All five entity searches in a single Postgres RPC `hub_search(q text)` returning a JSON union → 1 round-trip instead of 5. Cached 30s by query string in React Query.
- Indexes: trigram on `patients.name`, `patients.phone`, `treatment_plans.title`, `invoices.invoice_number`, `production_jobs.display_id`.
- Result rows lazy-render (virtualized after 20 items).
- No realtime subscriptions added — push happens through existing `agent_alerts` channel only.

## C. My added suggestions (low-cost, big UX)

1. **"Pin to context" rail** — right side shows the active patient + one-tap chips: Plans · Aligners · Invoices · Messages · Assets · Journey. Replaces the need for sidebar on hub.
2. **Keyboard-first**: `↑/↓` results · `Enter` open · `Cmd+Enter` open in side rail · `Cmd+Shift+Enter` open as full page · `?` ask AI · `Esc` clear.
3. **Per-user hub layout memory** — last 3 widgets the user opened are surfaced as small "Resume" tiles when the hub is empty.
4. **Voice context awareness** — if a patient is pinned, voice "start aligners 20 stages every 14 days" skips name resolution. Saves a step.
5. **Undo bar (10s)** for every save inside a projected widget — already discussed, now actually wired (uses `lib/undo-toast.ts`).
6. **Compliance ring on patient chip** — derived %, red if <60% — surfaces aligner adherence without opening the patient.
7. **Server-rendered "Today" digest** sent at 8 AM IST to each tagged team member: their patients due / overdue / messages.

## D. Completeness sweep (gaps I'm closing)

- `aligner_treatments` had no edit-history → add to `edit_history` triggers (re-tagging audit).
- `aligner_changes` photo upload accepted but never displayed → render thumbnails in Manage tab.
- Patient portal had no way to message the doctor *about an aligner* → "Message about Aligner #X" button on `AlignerProgressWidget`.
- MiniHubPill was hidden on mobile → add 44px FAB variant.
- IntentBar had no error recovery on failed classify → toast + keep typed text + offer "search instead".
- `/aligner-confirm` token had no rate-limit → add IP-bucket on edge function.
- ErrorBoundary was missing around `WidgetProjection` children → wrap.

## E. Files

**New (5)**
- `src/components/hub/HubLiveSearch.tsx` (cmdk inline panel)
- `src/components/hub/HubContextRail.tsx` (right pinned-entity rail)
- `src/components/hub/AlignerManageWidget.tsx` (schedule + team + comms tabs)
- `src/lib/hub-search.ts` (typed wrapper for `hub_search` RPC)
- Migration: aligner team columns, `agent_alerts.assignee_user_id`, trigram indexes, `hub_search` SQL function, edit-history trigger.

**Edited (8)**
- `src/components/hub/IntentBar.tsx` (inline results, keyboard nav)
- `src/components/hub/AlignerStartWidget.tsx` (team picker + designer)
- `src/components/hub/AlignerProgressWidget.tsx` (message-about-aligner)
- `src/components/hub/WidgetProjection.tsx` (side-rail mode + ErrorBoundary)
- `src/components/MiniHubPill.tsx` (inline expand, mobile FAB, `/` shortcut)
- `src/hooks/useProactiveNudge.ts` (filter by `assignee_user_id`)
- `src/services/aligner.ts` (team APIs + scoped notifications)
- `supabase/functions/agent-pulse-monitor/index.ts` (route by tagged team)
- `supabase/functions/aligner-confirm-token/index.ts` (rate limit)

## F. Acceptance

- Doctor opens hub → types "joh" → sees patient John Doe with relational badges → clicks → context rail pins John, chips morph to patient actions → clicks "Start aligners" → widget projects with team picker → tags coordinator + designer → save → all three get an in-app + email notification, audit row written.
- Coordinator's hub now glows on the "Aligners due today" chip ONLY for John (not every patient in the lab).
- Patient confirms early → series re-baselines, all tagged team get a digest entry.
- ⌘J on `/billing` expands inline, search "INV-2025" jumps to invoice without leaving page.
- All searches < 200 ms, single network call, no idle traffic, no AI cost on typing.

Approve and I ship in one pass.
