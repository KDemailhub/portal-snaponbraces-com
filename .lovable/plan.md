
The user is concerned they don't see the agentic changes in the running app. Looking at what's already shipped:

- Milestone 1 (foundation, services, conflict resolver, audit extensions, admin boot): DONE
- Milestone 2 (kb-ingest, kb-query edge functions, kb-assets bucket, AgentIngest page): DONE
- Milestone 3 (CommandCenter page, agentic UI primitives, agent-pulse-monitor cron): DONE

So the code is in. Why nothing visible? Two likely reasons:
1. Feature flags `command_center` and `knowledge_engine` are OFF in `app_feature_flags` → CommandCenter shows "disabled" card, AgentIngest similarly gated.
2. The new routes `/command` and `/agent/ingest` aren't surfaced in any nav (Sidebar/BottomNav/MoreDrawer) — user has to type the URL.
3. The user is on `/` (Dashboard), which is unchanged by design (M3 was additive, not a replacement).

The user's latest prompt restates the same Bimodal plan already executed. So I just need to:
- Confirm we're aligned (everything they asked is built).
- Flip the flags ON.
- Add nav entries so the new surfaces are reachable.
- Wire one visible cue into the existing Dashboard so the change is felt immediately.

Keep it tight.

# Plan: Make the Bimodal Agentic Layer Visible

## Why nothing changed visually
The whole bimodal stack is already shipped (services, conflict resolver, kb-ingest/kb-query, agent-pulse-monitor cron, CommandCenter, AgentIngest, PulseIndicator/StatusGlow/CapacityHeatmap). It's hidden because:
1. Feature flags `command_center` and `knowledge_engine` default to `false` → both pages render a "disabled" card.
2. No nav links to `/command` or `/agent/ingest` were added, so they're invisible unless typed manually.
3. The legacy `/` Dashboard wasn't touched (M3 was deliberately additive).

## What I'll do (one focused ship)

1. **Flip the flags ON** (migration): set `command_center=true`, `knowledge_engine=true`, `agentic_v1=true` in `app_feature_flags`. Reversible — admin can toggle later.

2. **Surface the new routes in navigation**
   - `Sidebar.tsx`: add "Command Center" (Sparkles icon, all roles) and "Knowledge Engine" (Brain icon, admin only).
   - `BottomNav.tsx` / `MoreDrawer.tsx`: mirror the same two entries on mobile.

3. **Make `/` visibly agentic** — add a single "Open Command Center" banner card at the top of `Dashboard.tsx` with a `PulseIndicator` and the live open-alerts count. Non-destructive: it sits above existing widgets.

4. **Promote `/command` as the post-login landing for non-admin roles** (admins keep `/`). One-line change in `Index.tsx` redirect logic, gated behind `command_center` flag.

5. **Verification checklist after deploy**
   - `/command` shows NBA card + role-projected stats + Brain query box.
   - `/agent/ingest` accepts a PDF, shows it processing → ready, and the question "what is in this manual?" returns a grounded answer with citations.
   - `agent-pulse-monitor` cron has run at least once; check `agent_alerts` rows exist for any overdue invoice / next-24h appointment.
   - `inkd@kdx.8shield.net` confirmed in `user_roles` as admin.

## Cost control note
All edge functions (`kb-ingest`, `kb-query`, `agent-pulse-monitor`) already use `google/gemini-2.5-flash`. No Pro/Ultra calls anywhere. No change needed.

## Files touched
- New migration: enable 3 flags.
- Edit: `src/components/Sidebar.tsx`, `src/components/BottomNav.tsx`, `src/components/MoreDrawer.tsx` (nav entries).
- Edit: `src/pages/Dashboard.tsx` (top banner only — nothing else moved).
- Edit: `src/pages/Index.tsx` (role-based landing redirect, flag-gated).

Nothing existing is removed or rewritten. Approve and I'll ship it in one pass.
