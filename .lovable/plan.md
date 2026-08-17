# Production readiness: verdict and remaining punch list

## Verdict

The application is **functionally production-ready for real users**: no critical
security findings, no cross-tenant leaks in the per-role sweep, RLS on all public
tables, finance/clinical/production/inventory modules verified, MCP/API surface
verified live against the published host, and build guards (schema drift, uncapped
queries, soft-delete) in place.

It is **not yet clean for a public launch** on three counts, all verified just now
against the live database, and all fixable in one pass:

1. Test/demo data is still resident in the production database.
2. The email queue has a backlog that nothing is draining.
3. Three seat types can sign in and see nothing.

Everything else is polish or deliberately deferred.

## Blockers before real users (P1)

**1. Remove the Test World from production data.**
Live counts: 14 test logins (`*@inkd-test.local`), 8 `TEST%` projects out of 30 total,
2 test organisations, and part of the 19 circles. Real users would see test clinics,
test doctors and test projects in pickers, reports and the graph.
Fix: run the existing "Remove test world" action in Admin -> Data Quality, then
re-verify counts and confirm zero orphans. Keep the seed/remove buttons for future
staging use.

**2. Email queue is not draining.**
`email_send_log`: 50 `pending` (oldest 25 May, newest 15 Aug), 21 `dlq`, 2 `bounced`,
26 `suppressed`, 29 `sent`. Sending works when triggered, but nothing is processing
the queue on a schedule, so notifications silently sit unsent.
Fix: confirm the scheduled processor is actually invoking the queue endpoint, replay
or expire the 50 pending rows deliberately (send / suppress / DLQ with a reason),
triage the 21 DLQ rows into permanent-fail vs retryable, and surface queue depth +
oldest-pending age in Admin so this cannot go unnoticed again.

**3. Seats that see nothing.**
`manager` (coordinator), `sales` and `agent` each see zero projects because they hold
no record assignment; `viewer` is indistinguishable from broken from the user's side.
Fix: on sign-in with zero access, show an explicit "no records assigned yet - ask your
administrator" state instead of empty tables, and make Admin -> Data Quality's
"access grants zero projects" check the place that resolves it (assign or Circle).

## Should fix soon (P2)

- **Staff profile exposure.** `profiles` is readable by every authenticated user
  including patients (display name, email, clinic). Scope to internal roles and drop
  email from the shared read.
- **Partner contact exposure.** `settings_entities` (clinic/doctor/lab/vendor emails,
  phones, GST, addresses) readable by every authenticated user. Scope to org/entity
  relationship or admin.
- **Realtime channels are open.** `realtime.messages` policies use `true`/`true`, so any
  signed-in user could subscribe to any topic. Add topic-scoped policies.
- **Organisation-name disclosure.** A finance-role member can list all organisation
  names (no rows leak). Scope the org list to memberships.
- **Clinical-notes read gap.** Assigned clinical staff who are not the original
  provider cannot read notes; coordinators can. Align the policy with the intended
  clinical team.

## Deliberately deferred (no action asked)

Storage backup export, Circle turns 6-14, slide-over/FAB consolidation, progressive
help hints, formal DPDP programme. Each is recorded in `docs/PRODUCTION-STATUS.md`
with its trade-off.

## Verification for the pass

- Parity snapshot before and after the test-world removal; zero movement on real
  tenant rows.
- Post-removal counts: 0 `*@inkd-test.local` logins, 0 `TEST%` projects, Data Quality
  clean, zero orphans.
- Email: pending backlog resolved to a terminal state, queue-depth panel shows live
  numbers, one fresh end-to-end send reaches `sent`.
- Re-run the 14-seat access sweep after the zero-access fix; expect no seat showing a
  bare empty screen.
- Re-run the security scan; expect the four warn-level RLS findings cleared.
- Publish afterwards (MCP/API/server routes only change on publish) and re-verify from
  outside, per the release checklist.

## Technical notes

Scoped changes only: migrations for the RLS tightening (`profiles`,
`settings_entities`, `realtime.messages`, clinical notes, organisation list), one
scheduled-invocation fix plus an admin queue panel for email, an empty-state component
for zero-access seats, and the existing remove-test-world routine for data cleanup.
No schema redesign, no finance-engine changes.
