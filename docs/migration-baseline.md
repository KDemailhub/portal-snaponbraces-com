# Pre-migration invariant baseline

Captured **19 Aug 2026** from live SQL and live guard runs, in the workspace where the app
is currently published. This file exists so the move to another workspace is *verifiable*
rather than hopeful: after migrating, re-run every check below and diff against these
numbers. Any difference is either explained or a defect — nothing is assumed.

Do not "refresh" a number in this file to make a check pass. If a value legitimately
changes, add a dated line underneath saying what changed and why.

## TIMING — read this first

**This baseline must be re-captured minutes before the migration, not days before.**
A baseline you have to explain is one you cannot diff cleanly. The 19 Aug capture
already drifted while still in this workspace: invoices recorded as 101 were 104 by
20 Aug, because the app is live and people keep working in it. Row counts, parity
checksums and per-login visibility counts are all live-moving values.

Procedure: freeze writes (or accept that you cannot), re-run every check in sections
A–E, overwrite the numbers, commit, and migrate as the very next action.

### Re-capture log

- **19 Aug 2026** — initial capture (invoices 101).
- **19 Aug 2026, later** — name-fallback branch removed from `can_access_patient`;
  project parity 620 pairs / 93 granted, checksum `bdd245ef36dc59a801ae373898562c39`
  identical before and after. Invoices now 104. **Superseded by the pre-move capture.**
- _(pending)_ **pre-move capture** — to be taken immediately before migrating.

## A. Security invariants

| Invariant | Value at capture | How to re-check |
| --- | --- | --- |
| Public tables | 135 | `pg_class` where `relkind='r'` in `public` |
| Tables without RLS | **0** | same, `relrowsecurity = false` |
| SECURITY DEFINER functions without `search_path` | **0** | `pg_proc` where `prosecdef` and no `search_path=` in `proconfig` |
| SECURITY DEFINER functions executable by `anon` | **9**, all intentional token-gated public entry points | `has_function_privilege('anon', oid, 'EXECUTE')` |

The 9 intentional anon-executable functions: `create_public_booking`,
`get_public_booking_slots`, `get_patient_portal`, `get_patient_portal_extras`,
`submit_patient_portal_action`, `resolve_capture_token`, `verify_signed_consent`, and two
trigger helpers reached only through their own triggers.

> **Regression found and fixed at capture time.** Re-provisioning the email domain in this
> workspace re-created the four PGMQ helpers (`enqueue_email`, `delete_email`,
> `move_to_dlq`, `read_email_batch`) **without** `search_path` — silently undoing an earlier
> hardening. `search_path` has been re-applied. **Re-check this immediately after any email
> re-provisioning in the new workspace; it is the known-fragile invariant.** Six further
> functions (`access_parity_probe`, `user_visible_project_count`, and four internal
> validation/sync trigger helpers) had `EXECUTE` open to `anon`/`authenticated` and were
> revoked in the same pass.

## B. Financial invariants

| Invariant | Value at capture |
| --- | --- |
| Invoices (not deleted) | 101 |
| Settled/paid invoices | 67 |
| Settled/paid invoices **not locked** | **0** |
| Receipts (not deleted) | 86 |
| Credit lots | 2 |
| Unattributed procedure records | **6** — still blocks rate-card activation |

## C. Data shape

| Thing | Count |
| --- | --- |
| Live projects (`archived_at is null`) | 31 |
| Archived projects | 0 |
| Entities (not deleted) | 16 |
| Profiles | 20 |
| Auth logins | 20 |
| Org memberships (`entity_users`) | 33 |
| Circles | 19 |
| Access parity snapshot rows | 85,272 |

## D. Notifications and email

| Thing | Count |
| --- | --- |
| Notification templates | 76 |
| Event reaction rules (total / active) | 18 / 17 |
| Active reactions with no matching template | **0** |
| Templates with no active reaction for their event type | **59** — dormant; the system looks more automated than it is |
| Distinct event types actually observed in `domain_events` | 16 |
| Emails in `sent` state | 31 |
| Emails dead-lettered | 35 — not retried automatically |

## E. Build guards (all passing at capture)

| Guard | Baseline / result |
| --- | --- |
| `lint-schema-drift` | 0 drifted refs; 4,554 read refs, 1,230 write keys, 251 rpc args checked |
| `lint-uncapped-queries` | 243 unbounded calls, at baseline |
| `lint-soft-delete` | 77 unfiltered reads (baseline 78) |
| `lint-notification-coverage` | all 41 email-enabled events have branded templates |
| `lint-project-surfaces` | 9 surfaces audited, pass |
| `lint-service-worker` | **not yet built** — required by `docs/local-first.md` §4 |

Both `lint-schema-drift` and `lint-uncapped-queries` refuse a raised baseline without an
explicit override flag and reason. Keep that property.

## F. Per-login visibility

The canonical definition is `public.user_visible_project_count(uuid)` — Circle-aware, one
definition shared by all four surfaces. It is now signed-in only, so it cannot be called
from the read-only SQL console; capture these by signing in as each test login.

Expected at capture, from the last measured pass:

| Login | Visible projects | Entities visible | Staff profiles visible |
| --- | --- | --- | --- |
| `test.sales@inkd-test.local` | 0 | 0 | 1 (self) |
| `test.agent@inkd-test.local` | 0 | 0 | 1 (self) |
| `test.coordinator@inkd-test.local` | >0 | 2 | 4 |
| `test.admin@inkd-test.local` | all | 16 | 20 |

> Marked as *expected*, not *re-measured this turn*: the entity and profile counts come from
> the scoping turns, and the visibility function is no longer callable from the console. The
> first task after migration is to re-measure all twelve cells by signing in, and to record
> the measured values here.

## G. Parity checksums

`access_parity_snapshots` holds 85,272 rows across labelled snapshots. The migration check
is: take a snapshot labelled `post_migration` in the new workspace, diff it against
`pre_migration_baseline`, and require **zero cells moving `false → true`**. A cell moving
`true → false` is investigated but not automatically a defect; a cell moving
`false → true` aborts.

## H. Post-migration checklist

1. Re-run every query in sections A–D and diff against this file.
2. Re-run all guards in section E.
3. Sign in as each login in section F and record measured counts.
4. Take the `post_migration` parity snapshot and run the direction check in section G.
5. **Last:** re-provision the sender domain and email queue — then immediately re-check
   section A's `search_path` invariant, because that is exactly what email provisioning
   breaks.
