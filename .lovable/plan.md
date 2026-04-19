
The user wants a major UX shift to a "Fluidic Command Hub" — voice/text intent bar, dynamic chips, generative widget projection, proactive suggestions. They asked me to also propose my ideas.

Current state:
- `/command` (CommandCenter.tsx) already exists with NBA card + brain query.
- `CommandPalette.tsx` exists (cmdk-based, ⌘K) for navigation.
- `useViewProjection(role)` already provides role lenses.
- Voice infra exists in codebase (`VoiceClinicalCapture.tsx`, `transcribe-audio` edge fn, `extract-clinical-from-voice`, `extract-case-from-voice`).
- Lovable AI gateway available with tool-calling for intent classification.

Plan should:
1. Build on existing pieces (don't duplicate cmdk or voice infra).
2. Stay additive — keep current routes and sidebar working, just shift `/command` into the new hub.
3. Use Web Speech API for live transcription + existing transcribe-audio fn as fallback for non-Chrome.
4. Intent classification via new edge fn `classify-intent` using gemini-2.5-flash with tool-calling (cheap, structured).
5. Generative projection = floating Sheet/Dialog containers that lazy-load existing form components — no rewrites.
6. Add my own ideas: ambient mode, undo timeline, intent confidence display, "explain why" on proactive glow, optional sidebar autohide.

Keep concise, present, stop.

# Plan: Fluidic Command Hub Overhaul

## Scope
Transform `/command` into a state-based, intent-driven workspace. Sidebar collapses to a thin rail. Existing pages stay accessible ("View Full Module" or sidebar expand). All modular forms become projectable widgets — no rewrites.

## Architecture

```text
                   ┌─────────────────────────────────────┐
                   │  INTENT BAR  (text + voice + ⌘K)    │
                   │  pulse cue while listening/thinking │
                   └──────────────┬──────────────────────┘
                                  │ NL utterance
                   ┌──────────────▼──────────────────────┐
                   │  classify-intent  (edge fn, Flash)  │
                   │  tool-calling → {intent, entities,  │
                   │  confidence, missing_fields[]}      │
                   └──────────────┬──────────────────────┘
                                  │
            ┌─────────────────────┼─────────────────────┐
            ▼                     ▼                     ▼
    Dynamic Chips        Generative Widget       Proactive Loop
    (role-scoped,        (floating Sheet        (NBA + glow chip
     entity-aware)        renders existing       w/ "why" tooltip)
                          form component)
```

## What's new (≤ 12 files)

### 1. Intent Bar `src/components/hub/IntentBar.tsx`
- Centered, glassmorphic input + mic button.
- Web Speech API for live transcription (Chrome/Edge); fallback to `transcribe-audio` edge fn for Safari/Firefox.
- `<PulseIndicator>` states: idle / listening / thinking / confirmed.
- Submits to `classify-intent` after 700ms silence or Enter.
- Keyboard shortcut: `/` to focus, `Esc` to abort.

### 2. Intent classifier `supabase/functions/classify-intent/index.ts`
- Model: `google/gemini-2.5-flash` (cost-controlled).
- Tool-calling schema returns `{ intent, role_context, entities{}, missing_fields[], confidence, conflict_hint? }`.
- Whitelisted intents: `add_patient, log_finding, check_schedule, create_invoice, update_job_status, asset_check, capacity_view, brain_query, open_module, view_full`.
- Server-side runs `conflict-resolver` lookups and returns hints (e.g. "John Doe exists").

### 3. Dynamic Chips `src/components/hub/ContextChips.tsx`
- Reads `useRole()` + `useViewProjection()` + last classified intent.
- Role-default chip sets defined in `src/lib/intent-chips.ts`:
  - **clinical**: Add Patient · Check Vitals · Resolve Conflict · Log Finding
  - **production**: Asset Check · Load Heatmap · Update Status · Capacity View
  - **accounts**: Aging Invoices · Draft Invoice · Record Payment
  - **admin**: Pulse Feed · Brain Query · System Health
- A chip can be `glow=critical` driven by `agent_alerts` row → "why" tooltip cites the alert.

### 4. Generative Widget Frame `src/components/hub/WidgetProjection.tsx`
- Floating centered Card (Radix Dialog without overlay-blocking) with smooth `scale-in` → `fade-out`.
- Lazy-loads existing form components via a registry:

```ts
// src/lib/intent-registry.ts
export const INTENT_WIDGETS = {
  add_patient: () => import('@/components/case-submission/PatientResolver'),
  log_finding: () => import('@/components/ClinicalFindingsPanel'),
  create_invoice: () => import('@/pages/Billing'),     // wrapper mode
  update_job_status: () => import('@/pages/ProductionJobEntry'),
  asset_check: () => import('@/pages/Inventory'),
  capacity_view: () => import('@/components/agentic/CapacityHeatmap'),
  brain_query: () => import('@/components/hub/BrainQueryWidget'),
  // ...
};
```
- Pre-fills props from classifier `entities`.
- "Done / Save" → service-layer call → conflict check → widget dissolves → toast + chip glow update.

### 5. Proactive Suggestion Loop `src/hooks/useProactiveNudge.ts`
- Subscribes to `agent_alerts` realtime (already shipping via pulse-monitor cron).
- Picks top alert by severity for the current user/role → returns `{ chipKey, reason, severity }`.
- ContextChips renders glow + tooltip explaining "why".

### 6. CommandHub page `src/pages/CommandHub.tsx`
- Replaces current `/command` content. Layout:
  - Top: IntentBar (centered, `max-w-2xl`).
  - Below: ContextChips row.
  - Center: WidgetProjection slot (empty by default).
  - Right rail (collapsible): NBA card + recent intents history + "Open full module" link.
  - Bottom strip: ambient pulse showing active background services.

### 7. Sidebar de-emphasis
- `Sidebar.tsx`: add `collapsed` mode (icon-only, 56px). Default collapsed on `/command`. Hover to expand.
- "View Full Database" / "Open Clinical Module" entries surface in chips and rail.

### 8. Index redirect
- Non-admin & non-patient roles land on `/command` (already partially done).
- Admin chooses (sticky toggle in profile): Hub or Classic Dashboard.

## My added ideas (additive, optional toggles)

- **Intent confidence pill**: small badge next to chip ("92%") so user sees when AI is unsure → click to refine.
- **Undo timeline (10s)**: every save shows a slim toast with an Undo bar — feels reversible, reduces fear.
- **Ambient mode**: when idle 30s, the hub dims and shows a single rotating insight from `agent_alerts` ("3 invoices overdue") — like a smart screensaver.
- **"Explain this nudge"**: every glowing chip has a `?` that opens a tiny popover citing the exact DB row (kept honest by Grounded-Data rule).
- **Recent intents tray**: last 5 utterances pinned to right rail, click to re-run.
- **No-route mode** (opt-in): when enabled, navigations within hub stay on `/command` (URL stays put, widget swaps). Browser back is intercepted to close widget first.

## Cost control
- All intent classification & brain queries: `google/gemini-2.5-flash` only.
- Voice transcription: prefer Web Speech (free, on-device) → fallback to edge fn only when unavailable.
- Debounce intent calls (700ms idle) to avoid spam.

## Safety
- Existing routes/pages untouched — sidebar still navigates anywhere.
- Feature-flagged behind `app_feature_flags.command_hub` (new row, default true).
- Voice mic permission requested only when user clicks the mic button.
- Conflict checks always run server-side before any save.

## Files to create
- `src/components/hub/IntentBar.tsx`
- `src/components/hub/ContextChips.tsx`
- `src/components/hub/WidgetProjection.tsx`
- `src/components/hub/BrainQueryWidget.tsx`
- `src/lib/intent-chips.ts`
- `src/lib/intent-registry.ts`
- `src/hooks/useProactiveNudge.ts`
- `src/hooks/useVoiceIntent.ts` (Web Speech wrapper + fallback)
- `src/pages/CommandHub.tsx`
- `supabase/functions/classify-intent/index.ts`
- Migration: add `command_hub` flag row.

## Files to edit
- `src/components/Sidebar.tsx` (collapsed mode + auto-collapse on /command)
- `src/pages/Index.tsx` (route to `/command` for hub)
- `src/App.tsx` (mount new route component)

## Acceptance
- Type "add patient John Doe" → PatientResolver projects with name pre-filled.
- Click mic, say "show production load next week" → CapacityHeatmap projects.
- An overdue-invoice alert exists → "Aging Invoices" chip glows with tooltip "3 invoices >30d overdue".
- Closing widget returns to clean hub, URL unchanged.
- Sidebar collapsed to rail on `/command`; clicking it expands; classic pages still work.

Approve and I ship in one pass.
