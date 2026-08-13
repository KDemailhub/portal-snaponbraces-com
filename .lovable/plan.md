# Part B — Cross-Module Wiring Audit (plan)

This is an audit-and-report pass, not a feature build. No behaviour changes this turn.
Deliverables B1–B4 land as markdown documents you can read end to end, plus a
prioritised gap list where each gap is described as "what a real user is doing,
what they see, what they must re-key by hand".

## What is already verified (pre-plan reads)

Reachable pages under the signed-in shell: 79 route files, plus 22 public/top-level
routes (share links, booking, kiosk, capture, auth, API). Service layer: 17 modules
under `src/services`, ~45 server-function wrappers.

Live row counts (this workspace, today) that shape the audit:

```text
domain_events 129 rows / 11 distinct event types    event_reactions 15 rules
notification_templates 52                            tasks 48
case_requests 26   production_jobs 17   receipts 70   expenses 3
clinical_findings 19   procedure_records 6   edit_history 9   tool_views 1
entity_links 0   journeys 0   quick_captures 0   visits 0
device_lots 0   vendor_orders 0   shipments 0   aligner_treatments 0
inventory_transactions 0
```

Zero-row tables are not proof of a dead feature, but they mean those chains have
never been exercised in this workspace — so they get traced in a live browser
session rather than inferred from row data. The 15 reaction rules against 11
observed event types is a candidate for the "reaction listening for an event never
emitted" bucket and will be confirmed by comparing reaction keys to every
`emit_event` call site in SQL triggers and app code.

## B1 — Module inventory

One row per reachable module/sub-module: entry route, primary tables, roles that can
reach it (from the permissions matrix and the route's own gate), and a status of
complete / partial / stubbed / dead. Status is decided by three checks per module:
route resolves, a read path returns data, and at least one write path completes.

## B2 — Integration matrix

Producer → consumer → mechanism (FK, DB trigger, `domain_events`, `entity_links`,
chip navigation, shared component) → verified working → gap. Every pair you listed
is covered, including the ones whose tables are currently empty. Each "verified"
cell is backed by either a executed query, a trigger definition, or a browser step —
never by reading a component and assuming.

## B3 — Golden journey traces (J1–J8)

Each journey is walked hop by hop in a real session against the live app. For every
hop: does data arrive automatically, arrive but incompletely, or require a human to
re-type it. Manual bridges are flagged as wiring gaps even when both sides work.
Where a journey cannot start because no seed data exists (aligner treatments,
visits, shipments, quick captures), the trace creates a scratch record, follows it,
and notes that the chain had never run here before.

Output per journey: a hop table with automatic / partial / manual / broken, plus a
short plain-language note at each break point.

## B4 — Orphan and dead-end hunt

All eight buckets: unreachable data, write-only UI, read-less tables, unnavigable
routes, permission rows without modules and modules without permission rows,
events with no reaction and reactions with no emitter, templates never triggered
and triggers with no template, and chips that don't navigate.

Plus the consistency sweep: patient / project / case naming, status vocabularies
that disagree between related tables (case_requests vs production_jobs vs shipments
vs invoices), and currency / date / timezone handling that differs by screen.

## Files produced

```text
docs/audit/b1-module-inventory.md
docs/audit/b2-integration-matrix.md
docs/audit/b3-golden-journeys.md
docs/audit/b4-orphans-and-consistency.md
docs/audit/gap-register.md   <- prioritised, plain-language, one row per gap
```

The gap register is the one to read first: severity, the user story behind it, and
whether the fix is a wiring change, a missing trigger, a missing read path, or a
naming fix. No fixes are applied in this pass — you get the register and decide.

## Technical notes

Evidence sources: read-only SQL against the live database (trigger and policy
definitions, event/reaction keys, template keys, row counts), static traversal of
route files and service wrappers, the notification-coverage and project-surface
linters already in `scripts/`, and Playwright sessions against localhost for the
journey traces. Nothing writes to production data except the scratch records the
J-traces need, each tagged so they can be removed afterwards.

Expect this to span several turns; each turn ends with the sections finished so far
committed to `docs/audit/` so progress is readable as it goes.

## Options that need your call

**Scratch records for the empty chains (aligner, visits, shipments, quick capture)**
1. WHAT CHANGES — The audit creates a few throwaway records to walk chains that have never run.
2. WHO NOTICES — Only you; they appear briefly in registers, clearly named `AUDIT-`.
3. WHAT BREAKS IF WRONG — A stray test row lingers in a register or a count.
4. REVERSIBLE? — Yes, deleted at the end of the pass.
5. WHAT IT COSTS ME LATER — Nothing.
6. RECOMMENDATION — Do it. Without it, four of the eight journeys can only be guessed at.

**Depth of the browser traces**
1. WHAT CHANGES — Either full click-through per journey, or code+DB tracing with spot-checks.
2. WHO NOTICES — You, in report confidence: click-through catches UI-only breaks that code reading misses.
3. WHAT BREAKS IF WRONG — Shallow tracing under-reports chip and navigation gaps, exactly your main worry.
4. REVERSIBLE? — Yes, can deepen later.
5. WHAT IT COSTS ME LATER — Full click-through takes more turns.
6. RECOMMENDATION — Full click-through for J1, J2, J5, J7; code+DB tracing with spot-checks for the rest.

**Scope of this pass**
1. WHAT CHANGES — Report only, or report plus fixes for anything trivially broken as it is found.
2. WHO NOTICES — You: fix-as-found gets value sooner but mixes audit and change in one pass.
3. WHAT BREAKS IF WRONG — Mid-audit fixes can shift the ground the later traces stand on.
4. REVERSIBLE? — Yes.
5. WHAT IT COSTS ME LATER — Report-only means a second approval round before anything improves.
6. RECOMMENDATION — Report only, as you asked, with a clearly ranked register so the fix pass is one approval.
