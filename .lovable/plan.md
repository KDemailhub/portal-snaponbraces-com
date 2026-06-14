# Pre-Launch Audit — Findings Report

Per your answers: **audit only, no code changes**, conservative (flag don't merge), go-live target = this week. Realtime priority = Clinical + Billing + Inbox + Production.

Sources cross-checked: live security scan (83 findings), DB linter (79), realtime publication (18 tables), 5 client files using `supabase.channel`, uncapped-query lint (190 hits), `docs/production-readiness-report.md` (Pass 4, 2026-05-30 verdict "ship-ready"), full route map (89 routes), Admin pages (14), Billing/Clinical surfaces.

Legend: **P0** = blocks go-live • **P1** = fix in first week post-launch • **P2** = polish.

---

## 1. Security & Cost Guardrails

| # | Sev | Finding | Why it matters (plain) | Recommended action |
|---|---|---|---|---|
| 1.1 | **P0** | Sender domain mismatch still in code: `send-transactional-email` hard-codes `notify.portal.snaponbraces.in` but you provisioned `info.inkd.snaponbraces.com`. DLQ already has 2 `403 no_matching_sender` rows. | Every app email will fail silently on launch day. | Decide the production sender domain, update the constant, redeploy. |
| 1.2 | **P0** | `receptionist` role can open `/billing/new` but **cannot** open `/billing` list or invoice detail. | They'll create invoices they can't reopen → orphaned drafts + support tickets. | Either grant list+detail read, or hide the "New invoice" nav for receptionists. |
| 1.3 | **P1** | 12 legacy `@dummy.local` user accounts still own imported invoices. | Those people can't log in. Real owners can't see their history. | Replace emails via Team Management before launch ads go live. |
| 1.4 | **P1** | Admin MFA flag exists (`admin_mfa_required`) but is **off**. With public domain about to go live, an admin password leak = total compromise. | One stolen password = full data. | Turn the flag on, enrol admins, then enforce. |
| 1.5 | **P1** | 190 Supabase selects flagged by `lint-uncapped-queries.mjs` (no `.limit()`). Default 1000-row cap is a soft floor; some tables (`audit_logs`, `communications`, `notifications`, `domain_events`) will cross that within weeks. | Slow pages + bigger Cloud bills as data grows. | Add `.limit(200)` defaults to the worst offenders (audit_logs, communications, notifications, domain_events, journey_steps). |
| 1.6 | **P2** | 83 security-scan findings — **0 high/critical**, all info/warn. Mostly intentional `SECURITY DEFINER` helpers (documented as accepted risk). | Already understood and accepted in prior report. | No action; re-run scan quarterly. |
| 1.7 | **P2** | `pg_trgm` already moved out of `public`; `pg_net` intentionally left. ✅ | — | — |
| 1.8 | **P2** | AI gateway cap default = 50k tokens/user/day. With multiple ops staff using the parser at the same time, you can hit this in 30 mins. | Users blocked, no warning. | Add a soft-warning UI banner at 80 % of cap (data already in `ai_usage`). |

---

## 2. Realtime Sync — Multi-User Correctness

You said realtime matters for **Clinical, Billing, Inbox, Production**. Here's what's actually wired today.

**Realtime publication covers 18 tables**: `agent_alerts, appointment_change_requests, appointments, assets, booking_requests, communications, invoices, journey_steps, journeys, notifications, patients, phases, plan_remarks, plan_sections, production_jobs, receipts, tasks, treatment_plans`.

**Only 5 client files open a `supabase.channel`**: `useQuickCaptures`, `PatientNotesLedger`, `ClinicalExecutionDashboard`, `BookingRequestsPanel`, `SessionGuard`. Everything else relies on **react-query refetch on focus** + manual `invalidateQueries` after writes.

| # | Sev | Finding | Why it matters | Recommended action |
|---|---|---|---|---|
| 2.1 | **P1** | **Billing list and invoice detail do NOT subscribe to realtime** even though `invoices` + `receipts` are in the publication. Two accountants on the same invoice will overwrite each other. | Silent data conflicts in money. | Add a channel in `Billing.tsx` + `BillingList.tsx` that invalidates the react-query keys on `UPDATE`. ~30 lines. |
| 2.2 | **P1** | **PatientDetail** (2,291 lines, the clinical hub) has no `supabase.channel` — relies on `useRealtimePatient` hook? **Verify**. If absent, two clinicians editing the same patient won't see each other's plan edits. | Same as 2.1 for clinical. | Audit `useRealtimePatient.ts` (already exists); ensure PatientDetail consumes it. |
| 2.3 | **P1** | **Inbox** uses polling, not realtime, even though `notifications` is in the publication. | Notifications feel laggy. | Subscribe in `useInbox` / `useNotifications`. |
| 2.4 | **P0-cost** | If you "subscribe everywhere equally", Cloud realtime bandwidth balloons. The current minimal-channel approach is actually correct for cost. | — | Keep the surgical pattern: only subscribe on **detail pages** and **list pages the user is staring at**. Never subscribe inside reusable cards that mount 50× in a list. |
| 2.5 | **P2** | No `useEffect` cleanup audit done for the 5 active channels. Repeated mounts can leak Realtime concurrent connections (billed). | Slow ramp-up of Cloud bill. | Verify each channel is torn down in its hook's cleanup. (Spot-checked `useQuickCaptures` — clean. Verify the other 4.) |
| 2.6 | **P2** | Production Kanban relies on react-query invalidation after drag. For multi-user kanban (two coordinators dragging), this is fine — server is source of truth, optimistic update reverts on conflict. ✅ | — | — |

**Recommendation:** Wire 2.1 + 2.2 + 2.3 before launch. Skip "everywhere equally" — it doubles the realtime bill for marginal benefit.

---

## 3. Admin Section — UX Duplication

You have **14 admin pages**. Several overlap in purpose. Findings (no consolidation proposed yet, you decide):

| Page | Purpose | Overlap | Suggestion |
|---|---|---|---|
| `AdminExports` | New "Backup & Restore" hub | Heavy overlap with `AdminArchives` (per-table soft-delete restore) | Keep both; rename **Archives → "Trash & Restore"** and **Exports → "Full Backup"** so users don't confuse them. |
| `AdminCatalogIO` | Excel import/export of presets + dedupe + slug backfill | Overlap with `PresetForms` (per-row CRUD) | Add a single "Catalog" parent in nav with two tabs: Manage / Import-Export. |
| `AdminPermissionsMatrix` + `AdminRolePermissions` | Two views of the same `role_permissions` table | Direct duplication | Pick one canonical view (matrix is more scannable), make the other a deep-link from it. |
| `AdminCriticalTransitions` + `AdminAutomation` | Event reactions + transition rules | Both edit the same `event_reactions` table from different angles | Merge under a single "Automation" hub with a Rules tab + a Critical-Transitions tab. |
| `AdminHealth` + `AdminAIUsage` + `AdminDataQuality` | Three separate observability pages | Same audience, same workflow ("is the platform healthy?") | Group under one "Operations" parent route with sub-tabs. |
| `AdminShareAudit` | Standalone | Logical sibling of `AuditLogs` | Move to a tab inside `/audit-logs`. |
| `AdminKnowledgeBase` + `AdminVisualGuides` + `AdminActivate` | Content tools | Distinct, keep separate. ✅ | — |

**Net:** 14 pages can become **8 pages with tabs**, no feature loss. Conservative mode = document only, don't remove until you approve each merge.

---

## 4. Clinical Section — UX Duplication

| Surface | Issue | Action |
|---|---|---|
| `PatientDetail.tsx` (2,291 lines) | Single mega-component. Every clinical screen hangs off it. | Not a UX issue for users, but a **maintenance/cost** risk — every render re-mounts everything. Split into a tab-router shell (cheap to do later, P2). |
| `ClinicalNotes` page + `PatientNotesLedger` component | Two surfaces for "patient notes" — page is rarely linked, ledger is embedded in PatientDetail. | Make the page a redirect to PatientDetail with the Notes tab open. |
| `ProcedureExecution` page + `ProcedureExecutionInline` (inside `ProceduresAndLedgerPanel`) | Two execution UIs for the same data. | Confirm the standalone page is still in nav. If not, delete (it's an orphan candidate). |
| `PlanEditor` + `PatientLedger` + `PatientDetail` | Three entry points to plans. | Acceptable — they target different roles. Document the canonical path per role in `/docs/role-journeys.md` (already partially done). |
| Orphan pages from Pass-4 report | `PatientPortal.tsx`, `CommandCenter.tsx`, `InboxAll.tsx`, `InboxNext.tsx` — not routed. | Add to bundle-weight backlog; delete after confirming no deep links. |

---

## 5. Billing Section — UX Duplication & Wiring

| # | Finding | Action |
|---|---|---|
| 5.1 | `Billing.tsx` is **1,339 lines** — invoice detail + creation + line-item editor + payment recording + print in one file. | Working code, but high regression risk on any change. Split into Detail / Edit / Receipts subcomponents post-launch (P2). |
| 5.2 | `BillingList` + `ExpensesList` + `ReceiptsList` + `PatientLedger` — 4 list views over overlapping money data. | Acceptable per-persona, but add a single "Finance" parent route with tabs so accounts staff stop URL-hopping. P2. |
| 5.3 | View-only mode for invoices (per memory) is correct and prevents accidental edits. ✅ | — |
| 5.4 | Credit tracking + print engine wired. ✅ | — |
| 5.5 | **No realtime on invoice detail** (see 2.1). | P1 — fix before launch. |
| 5.6 | Receptionist routing gap (see 1.2). | P0. |

---

## 6. Cross-Module Wiring Sweep

Verified intact (per Pass-4 + spot-checks):

- ✅ `patient_id = project id` invariant holds across `entity_links`, `journeys`, `production_jobs`, `messages`, `invoices`, `shipments`.
- ✅ Case conversion → auto-creates production jobs.
- ✅ All 7 share-link token types resolve.
- ✅ All 13 roles route to a valid `RoleHome`.
- ✅ Impersonation cascades via `useAuthBootstrap`.
- ✅ Patient role hard-scoped to `/portal`.

Gaps:

| # | Sev | Gap | Action |
|---|---|---|---|
| 6.1 | **P1** | FAB registry only used by `ClinicalWorkflowPanel` + `OrderSummaryRail`. Production / Inventory / CRM / Billing list pages have no contextual quick-action. | Add `useRegisterFab` to those 4 hub pages. Pure additive. |
| 6.2 | **P2** | Knowledge service self-labelled "M1 stub". | Raise to P1 only if agent answers are user-facing in production. |
| 6.3 | **P2** | Appointment date filters use `new Date()` without IANA TZ. Single-TZ today → safe. Multi-clinic in different TZs → off-by-one. | Wrap with `date-fns-tz` when you onboard a second TZ. |

---

## 7. Counterproductive Code / Redundancy

| Item | Recommendation |
|---|---|
| 4 orphan pages (`PatientPortal`, `CommandCenter`, `InboxAll`, `InboxNext`) — bundle weight without users. | Delete after confirming no deep links. |
| Three `tableMap` literals in `AdminArchives` already consolidated in Pass 3. ✅ | — |
| `RoleHome` + `Index` both can land on `CommandHub` for admins — two doors to one room. | Confirm Index is reachable; if not, drop. |
| Some Edge Functions log full payloads at `console.log` level. | Cloud log volume = $. Downgrade to `console.debug` or gate behind `DEBUG` env var. P2. |

---

## 8. Go-Live Recommendation

**Verdict: Conditional GO this week** — same as Pass-4 verdict but with the new sender-domain reality.

Must do before launch (P0):

1. Fix sender domain in `send-transactional-email` (1.1)
2. Fix receptionist billing route gap (1.2)

Strongly recommended in first week post-launch (P1):

3. Realtime on Billing detail, PatientDetail, Inbox (2.1–2.3)
4. Replace `@dummy.local` user emails (1.3)
5. Enable admin MFA (1.4)
6. Cap the worst uncapped queries (1.5)
7. Add FAB to Production/Inventory/CRM/Billing list (6.1)

Everything else is polish (P2) — pursue post-launch.

---

## What I'm asking you to choose next

Pick any subset of P0/P1 items above and reply with the numbers (e.g. "fix 1.1, 1.2, 2.1, 2.2, 2.3"). I'll implement only what you list, in conservative mode — no UX consolidation, no deletions, no broad refactors.
