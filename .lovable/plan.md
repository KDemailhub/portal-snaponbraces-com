# Org-Scoped Access Control — Design & Question List (no code this turn)

## Current state (verified live)
- `role_permissions`: 176 rows, all `scope='global'`; `scope` is read by nothing.
- `has_permission(_user,_module,_action[,_resource])` precedence today: admin short-circuit → resource override → resource role grant → module override → module role grant. No org argument, no org input at all.
- `entity_users`: role + is_primary exist; only `is_org_primary()` (rate cards) consults them.
- `access_snapshot()` already produces user × project × granted + reason. That is the blast-radius harness.
- Today: 1 organisation, 0 entity_users, 0 affiliations, 0 rate cards. Nothing real depends on org scoping yet — this is the safest possible moment to change it.

## D1. Org-scoped roles
`entity_users.role` becomes an enum-like check: `owner | admin | manager | member | viewer`.

New signature (old ones kept as wrappers so no call site breaks):
```
has_permission(_user uuid, _module text, _action text, _resource text, _org uuid) -> boolean
```
Precedence, first match wins:
1. platform admin (`has_role(user,'admin')`) → true
2. explicit user override on the resource permission → its value (deny wins)
3. explicit user override on the module permission → its value
4. global role grant (`role_permissions` where scope='global')
5. org role grant (`role_permissions` where scope='org' AND role = the caller's `entity_users.role` for `_org`)
6. otherwise false

**How the two combine: additive only.** Org role can grant, never restrict. Reason: a restricting org role creates "works in org A, silently broken in org B" bugs and makes RLS non-composable. Restriction stays with one mechanism only — `user_permission_overrides` (explicit deny). `_org = NULL` behaves exactly like today, so every existing policy and screen is unchanged until it opts in.

Org role → grant sets live as new `role_permissions` rows with `scope='org'`; no new table, no competing config.

## D2. Platform-only actions (never grantable to an org role)
Create/delete organisation; change a person's **global** role; grant/revoke platform admin; cross-org visibility and cross-org reports; purge/hard-delete and archive restore; edit `permissions` / `role_permissions` themselves; rebind identity links across orgs; email/domain, cron, feature-flag and AI-cap configuration; impersonation and share-audit review; billing of the platform itself. Rationale: each one either changes the rules engine or crosses a tenant boundary.

## D3. Atomic onboarding
One server function `provision_org_member`. Auth-user creation sits outside Postgres, so the order is deliberately **invite-first, commit-last**:
1. Resolve or create the invite record in a `pending` state (DB, own small transaction) — this is the idempotency key.
2. Create/lookup the auth user (admin API). If it fails → invite stays `pending`, nothing else written, safe to retry.
3. Single DB transaction with the returned auth id: profile + base global role + `user_assignment` + `entity_users` membership + invite → `completed`. Any failure rolls all of it back.
4. Reconciler: a `pending` invite older than N minutes with an auth user but no membership is listed on the Organisation → Activity tab with a one-click "finish provisioning". A `pending` invite with no auth user can be cancelled.

This is exactly what produced the 11 `@dummy.local` logins and 4 dead assignments: step 2 succeeded, step 3 never ran, and nothing noticed. The reconciler is the part that makes it not happen twice. Provisioning refuses to complete with zero assignments — an empty app is treated as a failure, not a state.

## D4. One Organisation screen
`/organisations` list → `/organisations/:id` with tabs **Profile, People, Access, Finance, Modules, Activity**, plus a New Organisation wizard (profile → modules → first owner → review).

Existing screens:
- **Admin → Assignments**: folded into People. Old route redirects.
- **Admin → Users**: kept as a platform-wide advanced view (global roles, cross-org search) — it owns the D2 actions and stays admin-only.
- **Admin → Identity**: kept as-is. It is a data-repair queue, not an org screen, and the 6 procedure rows depend on it.

## D5. Per-org module enablement
`settings_entities`/organisation row gets an enabled-modules list; navigation, route guards and `has_permission` all read the same resolver. A disabled module denies before permissions are even consulted.

Interaction with `org_claim_types`: no overlap, and we keep it that way. Modules answer "does this tenant see production at all"; `org_claim_types` answers "which contribution claim types this org uses" — a finance detail *inside* an enabled module. The Modules tab will show claim types as a read-only consequence of enabling Finance, with editing staying on the Finance tab, so there is one owner per setting.

## D6. Separation of duties
Achievable with today's structure, no schema change: "manage people" and "read clinical records" are separate `permissions` rows, and clinical RLS goes through `can_access_patient`, which never consults `entity_users`. So an org `admin` gets people/access/finance grants and no clinical grant by default. The one thing to police: do not add org membership as a branch inside `can_access_patient` — project access must stay assignment-driven.

## C1. Ledger grain (no change this turn)
Today `shadow_sync_invoice` resolves the earning party from `patients.doctor_id` / `clinic_id`. So if a locum performs a procedure on a patient registered to another doctor, **the registered doctor earns the share and the locum earns nothing.**

Options:
- **A. Keep project grain.** Matches your per-invoice accrual answer, simplest, but systematically underpays locums/associates.
- **B. Procedure grain.** Accrue per `procedure_records.performed_by_entity_id`, roll up to the invoice. Correct attribution; requires every billable line to trace to a procedure, and the 6 unattributed rows must be resolved first.
- **C. Hybrid (recommended).** Keep per-invoice accrual, but resolve the party per line: use `performed_by_entity_id` when the line traces to a procedure, otherwise fall back to `patients.doctor_id`. One invoice can then split across two earners. No re-pricing of history — shadow mode only, forward-dated.

## C2. provider_id rename
Own change, later. `provider_id` appears **68 times** across `src/`, but most are `appointments.provider_id` (a different column that keeps its name). Procedure-specific call sites: **9 lines in 4 files** — `ProcedureExecution.tsx`, `ProcedureExecutionInline.tsx`, `ProcedureExecutionVoice.tsx`, `QuickProcedureDialog.tsx` — plus the generated types and any view/RPC selecting it. Plan: add the new column, dual-write, sweep, drop.

## Blast radius and proof
Before each step: snapshot `access_snapshot()` into a temp table. After: full diff on user × project × granted. **Expected diff: zero rows** for every step except the one that deliberately adds a membership grant, where the diff must match exactly the rows I predicted in advance.

Untouched by design: share links, patient portal, booking links. They resolve through token functions and `_portal_care_team`, none of which read `entity_users` or `role_permissions` — a grep-level check plus one live click on each of the three link types is the proof.

**Riskiest step: changing `has_permission`** — everything routes through it. Rollback: it is a single `CREATE OR REPLACE`; revert restores byte-identical prior behaviour, and because the org branch is additive with `_org = NULL` defaulting, the new version is a no-op until data exists.

## Sequence (smallest shippable first)
1. **Org role vocabulary + validation** (DB only). Click: nothing changes. Fails if any existing membership row is rejected.
2. **`scope='org'` grant rows seeded, still unread** (DB only). Click: Admin → Permissions Matrix shows an Org column. Fails if global grants shift.
3. **`has_permission` gains `_org`, additive** (DB only). Click: every screen behaves identically. Fails if `access_snapshot()` diff is non-empty.
4. **Module enablement resolver + nav gating** (both). Click: disable Production for the org, the nav item and route both go away. Fails if a disabled module is still reachable by URL.
5. **Organisation screen, read-only** (code only). Click: `/organisations/:id` shows real people and assignments.
6. **Atomic provisioning + reconciler** (both). Click: invite a person, confirm they land in a populated app; force a failure and confirm no orphan login. Fails if any invite completes with zero assignments.
7. **Route redirects for Assignments** (code only). Click: old URL lands on People.

**Must not share a commit:** step 3 (`has_permission`) and step 6 (provisioning) — one is the rules engine, one writes access rows; combined, a bad diff is unattributable. Also keep step 3 and step 4 apart.

## Questions
1. **Can an org owner invite people directly?** (a) Yes, directly, within their org only. (b) They request, you approve — every new login crosses your desk. (c) Direct for viewer/member, approval needed for admin/owner. **Recommend (c)** — removes your bottleneck for routine staff, keeps you in the loop for anyone who can grant access.
2. **Can an org role give someone more than their global role?** (a) No — org role can only re-grant a subset of what they already hold globally. (b) Yes — org role adds powers inside that org only. (c) Yes, but capped: never the platform-only list in D2. **Recommend (c)** — it is the only option where a clinic can run itself without you handing out global powers.
3. **What does a viewer see?** (a) Read-only everything the org has, clinical included. (b) Read-only operational data (projects, orders, appointments) but no clinical notes and no money. (c) Read-only plus finance, no clinical. **Recommend (b)** — safest default; specific people can be lifted individually.
4. **A person in two organisations?** (a) One login, switch org from a picker, permissions resolve per active org. (b) Separate login per org. (c) One login that sees both orgs merged. **Recommend (a)** — (b) recreates the dummy-account mess, (c) breaks tenant separation.
5. **Does org authority ever include clinical access?** (a) Never — always a separate grant. (b) Owner only, by default. (c) Configurable per org. **Recommend (a)**, per D6.
6. **Ledger grain (C1)?** Options A/B/C above. **Recommend C.**
7. **Do the 11 `@dummy.local` accounts get memberships?** (a) Leave them out of every org — they stay history-only. (b) Attach them to your own org for tidiness. **Recommend (a)** — you already chose to preserve them for history; giving them memberships gives them access.
