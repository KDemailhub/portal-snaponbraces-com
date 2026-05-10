
# Application Audit — Gaps, Bugs, Inconsistencies, Improvements

Scope: everything except email config. This is a review only — no code changes will be made until you approve targeted follow-up plans.

## 1. Vision recap (what we're building toward)

A relational dental-OS where **`patient_id` IS the project id**. Project (Patient) → Phases → Plans → Workspace, with cross-cutting `entity_links`, `journeys`, `journey_steps`, and a unified `domain_events` + `event_reactions` engine. Roles: 12 (admin, doctor, clinic, lab, production, designer, dispatch, coordinator, customer_agent, accounts, sales, user, patient). Front door = `CommandHub`; universal next-actions feed = `/inbox`.

## 2. Confirmed working

- Inbox RPC (`get_my_inbox`) — repaired today.
- Quick Capture pipeline — captures land in DB; AI review handler exists; visible under `/inbox` Captures tab.
- `event-dispatcher` — reaction runs all green: `create_production_job`, `mark_plan_complete`, `notify_*` (10+ handlers) all `succeeded`. 100% of recent domain_events processed, 0 dead.
- Universal lots + vendor orders spine, RBAC for clinic report-only view, journeys/journey_steps realtime.
- 12-role landing (`/home` → RoleHome) and FAB invariant.

## 3. Pending / incomplete

- **Dispatch → Invoice auto-handoff.** Memory marks it pending. Today, terminal stage doesn't auto-create an invoice — the relational vision is broken at the last mile.
- **Sidebar entry for `/admin/share-audit`** never added (docs flag).
- **Density toggle** in Profile (Part D-3) not surfaced.
- **Service-layer migration (Part B).** Linter still flags 7 surfaces with direct Supabase mutations: `PatientDetail` (20), `PlanEditor` (9), `Billing` (7), `DispatchDashboard` (3), `WorkOrderDetail` (2), `ProcedureExecution` (2), `BillingList` (1). This bypasses audit logs, entity_links updates, and realtime invalidation — root cause of "fix one thing, break another."
- **README** is a stub (`TODO: Document your project here`).
- No `mark_plan_complete` reverse path: if a delivered job is rolled back, plan stays `completed`.

## 4. Bugs / inconsistencies found

### Financial / billing
- **Billing page mutates Supabase directly** (7 sites). Means: invoice edits don't always emit `invoice.*` domain events, so accounts notifications and ledger updates can drift. High risk of "paid invoice not reflected on patient ledger" type bugs.
- **Credit balances** are visualised but there is no automated rule to apply credit against the next invoice — accountant has to do it manually. Inconsistent with relational vision.
- **No FX/locale lock on currency.** `format.ts` formats numbers but invoices, expenses, and ledger don't enforce a single currency at the org level — a clinic could enter `₹` while expense module shows USD.
- **Expenses ↔ inventory consumption** not joined: low-stock event fires from inventory thresholds but doesn't reconcile against expense receipts.
- **Receipts** (`ReceiptsList`) and **PatientLedger** rebuild totals client-side. If a payment is voided, no triggered event recomputes ledger — can cause negative balance drift.

### Data integrity
- `notify_patient_doctor` fallback for shipments resolves `patient_id` from job_ids — but only if `payload.job_ids` is present. Shipments created without that payload silently skip notifications.
- 114 Supabase linter warnings — mostly extensions in `public` and SECURITY DEFINER functions exposed to anon/authenticated. Two anon-callable SECURITY DEFINER functions are real risk; the other 110 are "signed-in execute" warnings on helpers like `has_role`/`can_access_*` which need explicit grant audits.
- `production_jobs.stage_count` hardcoded to 14 in event-dispatcher seed but seeded with only 6 stages. Off-by-design.
- `treatment_plan.completed` re-emits an event but no reaction listens — dead branch.

### UX / behavior
- Two parallel inbox routes (`/inbox`, `/inbox/next`, `/inbox/all`) with overlapping responsibilities — users have reported confusion and the "Next" tab swallowed Captures when it 400'd.
- Quick Capture has no "snooze" — only AI review / archive / delete.
- `RoleHome` re-imports old dashboards (Dashboard, DoctorDashboard, ClientDashboard, UserDashboard) — creates 4 dashboard files to maintain when one templated dashboard with role-driven widgets would suffice.
- `Index.tsx` hub-first vs `RoleHome` role-first — duplicate landing logic.
- Sidebar / MoreDrawer / CommandPalette / nav-catalogue are 4 places nav lives. Drift is inevitable.

### Security
- 2 anon-executable SECURITY DEFINER functions need EXECUTE revoked from `anon`.
- No rate limit on `quick_captures` insert — spammable.
- `entity_links.can_access_entity` whitelists known kinds; unknown kinds → admin only. Good, but no test coverage.

## 5. What I would do differently

1. **Single source of truth for mutations.** Every write goes through `src/services/*` which (a) calls supabase, (b) emits a domain_event, (c) invalidates query keys. Surface lint is already failing on 7 pages — make it CI-blocking.
2. **One Inbox.** Collapse `/inbox`, `/inbox/next`, `/inbox/all` into one page with tab state + URL params. Eliminates the regression class we just fixed.
3. **One Dashboard shell.** Replace `Dashboard / DoctorDashboard / ClientDashboard / UserDashboard / FinancialDashboard / DispatchDashboard / ProductionDashboard` with `<RoleDashboard role={...}>` driven by a widget registry. RoleHome only maps role→preset.
4. **One Nav source.** `nav-catalogue.ts` becomes authoritative; Sidebar / MoreDrawer / CommandPalette / Bottom-nav all read from it.
5. **Financial integrity layer.** A `services/billing.ts` API + DB triggers that: emit `invoice.created/updated/paid/void`, recompute ledger materialised view, auto-apply credit on next invoice (configurable), enforce org-currency.
6. **Close the loop on production → dispatch → invoice.** Add the missing reaction `auto_invoice_on_dispatch` + the "Generate Invoice" CTA on `ready_dispatch`.
7. **Realtime QA harness.** A nightly e2e (we already have `e2e-lifecycle-harness` edge function) that walks: case → plan → approve → job → stages → dispatch → invoice → paid → ledger zero. Catches relational regressions before the user does.
8. **Test pyramid.** Currently only `src/test/example.test.ts`. Add Vitest specs for every `services/*` and Playwright smokes for the 12 role journeys (the table in `docs/role-journeys.md` is already the spec).
9. **Memory hygiene.** Memory index has 18 files; `mem://features/dental-os/entity-links-journeys-inbox` is referenced but missing the `.md` suffix in some lookups. Tighten.
10. **Docs.** Replace README stub with a one-page architecture diagram + the 6 core invariants (patient_id == project_id, all writes via services, single inbox, etc.).

## 6. Risk-ranked next batches (proposed, not started)

```text
P0 — Financial integrity & relational closure
   - Move Billing/PatientDetail/PlanEditor/Dispatch/WorkOrder/ProcedureExecution writes into services
   - Add auto_invoice_on_dispatch reaction
   - DB trigger: ledger recompute on payment void
   - Org-level currency lock

P1 — Security cleanup
   - Revoke anon EXECUTE on SECURITY DEFINER functions (2 critical, audit the other 110)
   - Move pg extensions out of public schema
   - Rate-limit quick_captures inserts

P2 — UX consolidation
   - Single /inbox route with tabbed state
   - Single RoleDashboard shell + widget registry
   - Single nav source (nav-catalogue.ts)
   - Sidebar entry for /admin/share-audit, density toggle in Profile

P3 — Quality & docs
   - Vitest coverage on services/*
   - Playwright smoke for 12 role journeys (use docs/role-journeys.md)
   - Re-enable e2e-lifecycle-harness on cron
   - Real README + architecture diagram
```

Each P-batch is independently approvable. I recommend starting with **P0** because that's where "fix one thing, break another" keeps happening — it's structural, not cosmetic.

## 7. Out of scope for this audit

- Email / transactional templates (you said you'll do these last in another workspace).
- Visual redesign — current shell is consistent, the issues are structural.

---

**Next step on your end:** tell me which P-batch (or which specific items inside one) to plan in detail. I'll come back with a concrete migration plan + SQL + file-by-file deltas before any code is written.
