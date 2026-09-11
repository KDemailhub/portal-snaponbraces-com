# Restore sign-in, finish outstanding fixes, one guided setup wizard

## 1. Why nobody can sign in

The hosted database behind the app is paused, so every sign-in attempt fails with
"Failed to fetch". This is not an app bug and no code change fixes it.

Step one: resume the hosted database, wait until it reports healthy, then sign in
on the live address and confirm the app loads. Everything else waits until this
passes.

## 2. Outstanding fixes (as chosen)

- Re-check the last six screens where a failed read could still look like an
  empty list, and correct any that do.
- The two invoices that are paid over their total (INV-2026-0025 over by 50.00,
  INV-2026-0027 over by 43.34): report both, then either keep the extra as
  customer credit or refund it — your call, presented as a single decision.
- Re-run every self check and guard after the database is back and report the
  pass/fail counts.

## 3. Workspace: one guided wizard

A single "Set up a workspace" flow with four steps, each with a plain summary
before it saves:

```text
Step 1  Organisation      who the tenant is
Step 2  Record            the clinic / lab / company / vendor they work at
Step 3  People            who gets a login, and under which record
Step 4  Access            what each person can see, with the live count
```

- Progress is visible: finished steps are ticked, the next action is named.
- Today's tabs stay as expert shortcuts; nothing is removed.
- The wizard is the recommended path from Workspace Setup and from the
  "what are you setting up?" chooser.

## 4. Duplicate names: warn and suggest linking

When a new name matches an existing organisation or record, the warning now also
offers the shortcut: attach this person to the existing one instead of creating a
second object with the same name. Continuing anyway stays possible — nothing is
blocked.

## 5. Not in this turn

- Email delivery and the direct-message email rule — only in the workspace where
  the sending domain is configured.
- Signing in as the other 12 roles to walk their screens (needs your approval per
  account).
- Re-parenting a record to another organisation, since it changes who can see
  what and needs its own before/after check.

## Technical notes

- `supabase--resume`, then poll `supabase--cloud_status` until `ACTIVE_HEALTHY`
  before any SQL.
- Failure-vs-empty: extend `ReadFailure` / `read-error.ts` to the remaining six
  read sites; no new patterns.
- Wizard: new `src/components/workspace/SetupWizard.tsx` composing the existing
  `NewOrganisationDialog`, `InlineEntityCreate`, `ProvisionMemberDialog` and the
  assignment editor — no duplicate write paths, all writes stay in current RPCs.
- Collision: extend `name-collision.ts` result with the matched object's id/kind
  and add a "use the existing one" action in `NameCollisionNotice.tsx`.
- No schema change, no access-bearing change, so parity should not move; snapshot
  `access_parity_probe()` before and after regardless and stop if any cell moves.
- Verify with typecheck, production build, Vitest, and the seven lint guards at
  their current baselines (no baseline raised).
