# Role-by-role journeys

This is the canonical smoke checklist for the 12 roles. After every release, walk each row, confirm the destination renders without 404 / blank / "not authorized", and that the listed primary actions complete end-to-end. `/home` (RoleHome) is the single switchboard — fix it there if a role lands on the wrong dashboard.

Universal: `patient_id` IS the project id. Every project link below resolves to a `patients` row. The conversational front door for power users is `/hub` (CommandHub); the FAB stack (A1) is the universal action launcher.

Legend: ✅ wired · ⚠ partial / known gap · ⛔ not applicable

| Role | Landing (`/home`) | Primary journey | Hub / inbox | Comms | Notes |
|---|---|---|---|---|---|
| **admin** | `CommandHub` | Anything. Smoke `/admin/*` pages, `/admin/share-audit`, `/admin/permissions-matrix`. | ✅ `/inbox` (All tab visible) | ✅ Messages | Full power; nothing should be hidden. |
| **doctor** | `DoctorDashboard` | Today's chairs → `/appointments` → open patient → `/patients/:id` → plan approval → `/plans/:planId` → `ProcedureExecution`. | ✅ `/inbox?view=next` | ✅ Project chat + direct | Quick capture FAB → `/snap`. |
| **clinic** | `ClientDashboard` | Patient list scoped to circle → `/patients/:id` → invoices `/billing` → comms. | ✅ `/inbox?view=actions` | ✅ Project chat | Read-only on production, lots, vendor data. |
| **lab** | `ClientDashboard` | `/production` board → `/production/jobs/:jobId` → lots `/production` (Lots tab) → vendor orders. | ✅ `/inbox?view=actions` | ✅ Project chat | Same shell as clinic; RBAC widens production write access. |
| **production** | `ProductionDashboard` | Kanban → job entry `/production/job-entry` → stage strip on each job → completion (auto-invoice + inventory consume via A6). | ✅ `/inbox?view=next` | ✅ Project chat | Stage transitions emit `journey_steps`. |
| **designer** | `ProductionDashboard` | Assigned designs filtered by user → asset upload on job → mark stage done. | ✅ `/inbox?view=next` | ✅ Project chat | Read-only on billing/dispatch. |
| **dispatch** | `DispatchDashboard` | Pending shipments (joined via `patient_id`) → mark dispatched → tracking. | ✅ `/inbox?view=next` | ✅ Project chat | Triggers terminal stage → invoice. |
| **coordinator** | `UserDashboard` | `/inbox` (Next + Actions) → `/appointments` schedule → `/kiosk` walk-ins. | ✅ `/inbox` | ✅ Project + direct | Owns the schedule. |
| **customer_agent** | `UserDashboard` | `/crm` hub → `/messages` (direct + project) → quick capture. | ✅ `/inbox?view=actions` | ✅ Hub + direct | No clinical write. |
| **accounts** | `FinancialDashboard` | `/billing` → `/expenses` → `/receipts` → `/patients/:id/ledger`. | ✅ `/inbox?view=actions` | ✅ Project chat | Read-only on clinical/production. |
| **sales** | `UserDashboard` | `/crm` hub → conversion → patient creation → handoff. | ✅ `/inbox?view=actions` | ✅ Hub + direct | Read-only on production/billing. |
| **user** (default) | `UserDashboard` | Role discovery prompt → admin assigns role → re-route via `/home`. | ✅ `/inbox` | ✅ direct only | Safe fallback for any unknown role. |

## Smoke flow

For every role above:

1. Sign in → land on `/home`. Confirm correct dashboard.
2. Open the FAB stack → at most one contextual FAB visible (A1 invariant).
3. Hit `/inbox` — counts in `useNavCounts` should match items shown.
4. Open one project (`patients/:id`) — Realtime channel attaches once (single `useRealtimePatient`).
5. Send a message in project chat — unread badge clears for sender, increments for everyone else (A5 unified read store).
6. For roles with write access, complete the role's primary write action; confirm the audit log row + entity_links update.
7. Sign out → `/auth` renders cleanly.

## Known follow-ups (tracked elsewhere)

- Some surface pages still mutate Supabase directly (see `node scripts/lint-project-surfaces.mjs`). Migration to `services/*` is Part B work.
- Sidebar entry for `/admin/share-audit` not yet added.
- Density toggle (Part D-3) not surfaced in profile yet.
