
This is a major architectural evolution. The user wants a Bimodal Agentic System layered on top of the existing app — additive, not destructive. Existing codebase already has: AuthBootstrap, RBAC (15 roles), can_access_patient RLS helper, audit_logs, notifications, edge functions for AI parsing, Lovable AI Gateway access, treatment workflows, production jobs, billing automation.

Key risk: scope is huge. I'll deliver in 3 ship-able milestones, each independently valuable, each behind a feature flag. Admin guarantee for inkd@kdx.8shield.net is already covered by `auto_grant_root_admin` trigger — I'll verify it fires and add a one-shot boot check.

# Bimodal Agentic System — Phased Build

## Architecture at a glance

```text
┌──────────────────────────────────────────────────────────┐
│                  FLUIDIC COMMAND CENTER (UI)             │
│  Role-projected widgets · Pulse cues · Heatmaps · NBA    │
└───────┬──────────────────────────────────────┬───────────┘
        │                                      │
┌───────▼────────────┐               ┌─────────▼──────────┐
│ TRANSACTIONAL CORE │               │ KNOWLEDGE ENGINE   │
│ (Supabase, RLS)    │   isolated    │ (AI Brain)         │
│ patients, plans,   │ ◄──no writes──┤ kb_documents,      │
│ jobs, invoices…    │               │ kb_chunks, kb_tags │
│ +conflict checks   │               │ +embeddings        │
└───────┬────────────┘               └─────────▲──────────┘
        │                                      │
        │           ┌──────────────────────────┴────────┐
        └──────────►│ AUTONOMOUS LOOP (cron + triggers) │
                    │ alerts · draft invoices · pulses  │
                    └───────────────────────────────────┘
```

## Milestone 1 — Foundation (ship first, low risk)

**Goal:** add the agentic substrate without touching existing flows.

1. **Admin guarantee** — App boot: invoke `ensure-root-admin` once; verify trigger `auto_grant_root_admin` covers `inkd@kdx.8shield.net`.
2. **Feature flags table** `app_feature_flags(name, enabled)` so every new layer can be toggled.
3. **Knowledge Engine schema** (isolated from transactional tables):
   - `kb_documents` — uploaded asset/manual/image (id, source_type, file_url, uploaded_by, status, created_at)
   - `kb_chunks` — extracted text segments (doc_id, content, embedding vector, page)
   - `kb_tags` — AI-generated metadata (doc_id, tag, confidence)
   - RLS: read for authenticated, write only via edge function/service role.
4. **Audit extensions** — add `actor_type` (`user`|`agent`) and `agent_run_id` to `audit_logs`; existing inserts unchanged (default `'user'`).
5. **`agent_runs` table** — every autonomous action logged with intent, role context, status, refs.
6. **Service layer scaffold** — `src/services/{clinical,production,billing,knowledge,agent}.ts` wrapping current Supabase calls. Existing components keep working; we migrate gradually.
7. **Conflict resolver** — `src/lib/conflict-resolver.ts` checks: duplicate patient (name+DOB), overlapping appointment slots, double invoice per plan, duplicate finding tooth+code. Returns `{ ok, conflicts[] }`. Wired into `services/clinical.save*` and `services/billing.createInvoice`.

**Files:** new migration; new services; new `lib/conflict-resolver.ts`; `App.tsx` boot hook; `lib/audit.ts` extension. **No existing UI changes.**

## Milestone 2 — Knowledge Engine + Ingestion Agent

**Goal:** separate AI brain users can populate and query, with hard grounded-data rule.

1. **Ingestion edge function** `kb-ingest`:
   - Accepts uploaded file (image/PDF/manual) → calls Lovable AI (`google/gemini-2.5-flash`) for OCR + summary + tags.
   - Stores text in `kb_chunks`, generates embeddings (`google/text-embedding-004` via gateway), writes `kb_tags`.
2. **Query edge function** `kb-query`:
   - Embeds question → vector search across `kb_chunks` + structured search across whitelisted Supabase views.
   - System prompt: *"Answer only from supplied context. If no match, return `{empty:true}`. Never invent."*
   - Returns answer + citations (kb_chunk ids OR transactional row refs).
3. **Ingestion Agent page** `/agent/ingest`:
   - Upload zone, list of past ingestions with status, retry, delete.
   - Admin-only by default; flag-gated for clinical leads later.
4. **Ask the Brain widget** in Command Center — chat-style, always shows citations; no answer = explicit "no data" state.

## Milestone 3 — Fluidic Command Center, Autonomous Loop, Living UI

**Goal:** role-projected workspace with proactive agent.

1. **`useViewProjection(role, contextId)` hook** — returns the lens payload:
   - Clinical (doctor): findings count, overdue recalls, next appointment, pending consents.
   - Production: jobs in queue, capacity %, ETA risks, missing assets.
   - Admin: union + agent_alerts feed.
   - Accounts: aging invoices, unbilled procedures.
2. **`/command` page** — replaces static landing for role-aware users with:
   - Top: NBA card (next best action, deterministic from `next_actions` rules).
   - Grid of role-projected widgets (lazy loaded).
   - Right rail: Brain query + agent_alerts.
3. **Autonomous Loop** (pg_cron every 5 min → `agent-pulse-monitor` edge fn):
   - Upcoming appointments (24h) → reminder notifications.
   - Overdue invoices → notify accounts + primary user.
   - Plan finalized without invoice → auto-draft (existing `tg_plan_finalized_auto_task` + new invoice draft).
   - Production capacity > threshold → `agent_alerts` row + heatmap glow.
   - Every action: row in `agent_runs`, audit with `actor_type='agent'`.
4. **Living UI primitives** (semantic colors only, no new tokens):
   - `<PulseIndicator severity>` — animated ring for overdue items.
   - `<StatusGlow level>` — soft outer glow on cards needing attention.
   - `<CapacityHeatmap data>` — color-graded grid for production load.
5. Wire into: `PatientDetail` header (pulse on overdue tasks), `ProductionDashboard` (heatmap), `BottomNav` notification badge (glow on unack alerts).

## Safety & non-negotiables across all milestones

- Every new table/feature behind `app_feature_flags` row.
- Every existing module untouched at code level (we wrap via services).
- Grounded-Data rule enforced in all AI prompts: refuse if no citation.
- All technical comments preserved (no comment stripping).
- New migrations are additive only; no `DROP`, no policy rewrites on existing tables.
- RLS isolation: `kb_*` tables never joined to patient data in queries; cross-stream answers only assembled in edge functions with role checks.

## What I'll ship first if you approve

**Milestone 1 only** (foundation + conflict middleware + admin guarantee). Then we evaluate before Milestone 2 (knowledge engine) and Milestone 3 (command center + autonomous loop).

## Open question before coding

Should I start with **Milestone 1 only** (recommended — 1 ship, ~6 files, zero UI risk), or bundle **M1 + M2** (foundation + knowledge engine, ~12 files, adds upload UI)? M3 should always ship last because it touches the most surface.
