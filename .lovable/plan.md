

The user wants:
1. Fix the flickering issue visible in the session replay (page loads "Loading..." then flickers)
2. Implement a "CaseGraph / Dental OS" vision — patient-case as center, role-adaptive single workspace, CareFlow timeline
3. Preserve admin `inkd@kdx.8shield.net` with password `Inkd@Admin2024!`
4. Use existing features, add new where needed

Session replay shows: page loaded at /, "Loading..." shown, "Back online" toast flashed and removed within 160ms — that's the flicker. Then mouse activity for ~3 minutes with no further events. Now they're on /auth.

Root cause of flicker: `useConnectionStatus` likely fires "Back online" on every mount, even when already online. Plus the dual loader in `Index.tsx` and `ProtectedRoute` both show "Loading..." causing a brief unmount/remount as auth resolves and role resolves separately.

Let me keep this concise and focused.

---

# Plan: Fix Flicker + Build CaseGraph (Dental OS)

## Part 1: Fix the flicker (small, high-impact)

**Root causes found in replay:**
- `Back online` toast fires on initial mount even when already online → 160ms flash
- `Index.tsx` loader → `ProtectedRoute` loader → child loader = 3 sequential "Loading..." screens that briefly unmount each other

**Fixes:**
1. `useConnectionStatus` — only toast on actual transitions (skip first mount).
2. Unify loading: single full-screen skeleton in `App.tsx` while auth+role both resolve; remove duplicate spinners in `Index.tsx` and `ProtectedRoute`.
3. `Layout.tsx` data fetch — render shell immediately, hydrate sidebar in background (no blocking spinner).

## Part 2: Admin guarantee

- Verify `inkd@kdx.8shield.net` exists; reset password to `Inkd@Admin2024!` via service-role; ensure `user_roles` row with `admin`. Idempotent migration / one-time edge action — no UI change.

## Part 3: CaseGraph workspace (the vision)

**New flagship page: `/case/:patientId` — replaces fragmented PatientDetail tabs with one unified screen.**

```text
┌────────────────────────────────────────────────────────────────┐
│  [⌘K Search]   Patient: John Doe • Case #SOB-1042   [Role ▾]  │
├──────────────┬──────────────────────────────┬──────────────────┤
│  CareFlow    │   Active Stage Workspace     │  Context Rail   │
│  (timeline)  │   (shape-shifts by role)     │                 │
│              │                              │  • Findings     │
│  ● Inquiry   │   ┌──────────────────────┐   │  • Plan         │
│  ● Consult   │   │ Receptionist: book   │   │  • Finance      │
│  ◉ Diagnosis │   │ Dentist: diagnose    │   │  • Lab stage    │
│  ○ Consent   │   │ Tech: production Q   │   │  • Docs         │
│  ○ Estimate  │   │ Finance: collect     │   │  • Tasks        │
│  ○ Payment   │   │ Owner: KPIs          │   │  • Comms        │
│  ○ Rx → Lab  │   └──────────────────────┘   │                 │
│  ○ Design    │                              │  Quick actions: │
│  ○ Approve   │   [Smart next step]          │  + Note + File  │
│  ○ Mfg       │   [Voice capture]            │  + Pay + Msg    │
│  ○ Insert    │                              │                 │
│  ○ Review    │                              │                 │
└──────────────┴──────────────────────────────┴──────────────────┘
```

**Three pillars:**

1. **CareFlow Timeline (left rail)** — vertical, collapsible, color-coded stages: Inquiry → Consult → Photos/Scans → Diagnosis → Consent → Estimate → Payment → Rx → Design → Approval → Mfg → Insert → Review → Refinement → Retention → Recall. Click any node = jump workspace + rail to that stage. Dots show completion / blocked / current. Auto-derived from existing data (case_requests, phases, plans, procedures, invoices, production_jobs, appointments, consents).

2. **Role-Shifting Workspace (center)** — same case, different lens via `useRole`:
   - **Receptionist** → next-action card: confirm appointment, collect docs, send intake form
   - **Dentist** → ClinicalFindingsPanel + voice capture + ICD-10 + tooth chart
   - **Orthodontist** → IPR diagram, staging, QC checklist, refinement trigger
   - **Technician** → production stage Kanban for THIS case + Rx + materials
   - **Accounts** → estimate vs paid, balance, send-link button, draft invoice approve
   - **Owner/Admin** → mini-KPIs (days-in-stage, GP%, bottleneck flag), full overview
   - **Patient** → simplified portal view (already exists — link in)

3. **Context Rail (right)** — always-on quick access to Findings • Plan • Finance • Lab • Docs • Tasks • Comms; collapsible cards, no tab switching.

**Persistent header**: ⌘K global search (already exists) + role-switcher dropdown for admins to preview any role's view of the same case (uses existing impersonation infra in read-only "lens" mode).

## Part 4: New connective features

- **Smart Next Step engine** — small rules table maps current stage → suggested action (e.g., plan approved + no invoice → "Generate estimate"). Inline button.
- **Days-in-stage badges** — surface SLA risk on CareFlow nodes (red if > target).
- **Case shortcut bar** — `/case/:id` deep-links from every list (Dashboard, SubmittedCases, Billing, Production, Kanban) so navigation always lands in one unified workspace.
- **Old menu kept** for power users / module-specific tasks (Billing, Production, CRM, Settings) — but Dashboard and patient/case clicks route to CaseGraph.

## Files to change / create

| File | Change |
|---|---|
| `src/hooks/useConnectionStatus.tsx` | Skip initial-mount toast |
| `src/App.tsx` | Single global auth+role gate; remove cascading spinners |
| `src/pages/Index.tsx` | Remove inner loader; rely on App gate |
| `src/components/ProtectedRoute.tsx` | Remove loader; rely on App gate |
| `src/components/Layout.tsx` | Render shell immediately; background-hydrate sidebar |
| `src/pages/CaseGraph.tsx` | **NEW** — flagship 3-pane workspace |
| `src/components/caseflow/CareFlowTimeline.tsx` | **NEW** — derived stage timeline |
| `src/components/caseflow/RoleWorkspace.tsx` | **NEW** — role-switching center pane |
| `src/components/caseflow/ContextRail.tsx` | **NEW** — right rail cards |
| `src/components/caseflow/SmartNextStep.tsx` | **NEW** — rule-based suggestion |
| `src/lib/careflow-stages.ts` | **NEW** — derive stages from existing tables |
| `src/App.tsx` routes | Add `/case/:patientId`; existing `/patient/:id` redirects to it (keep old for back-compat) |
| `src/pages/Dashboard.tsx`, list pages | Patient links → `/case/:id` |
| `src/components/Sidebar.tsx` | Add "CaseGraph" entry; keep all existing nav |
| Migration | Ensure `inkd@kdx.8shield.net` admin + password reset (one-shot edge function) |

## Out of scope (this pass)

- TanStack Query migration (keep current data hooks)
- Replacing all module pages (they remain — CaseGraph is additive)
- New AI features beyond existing voice capture (reuse what exists)

## Verification

1. Refresh `/` → no "Back online" flash, single smooth loader, no remount flicker.
2. Login as `inkd@kdx.8shield.net` / `Inkd@Admin2024!` → admin dashboard.
3. Open any patient → lands on `/case/:id`; CareFlow + workspace + rail render.
4. Switch role-lens (admin only) → workspace re-skins without reload.
5. Smart next-step suggests correct action per stage.
6. Existing modules (Billing, Production, Kanban, etc.) unchanged.

