# Draft plans: admin-only read (migration 0076)

**Rule:** a treatment plan with `status = 'draft'` is readable only by platform
administrators. Every other status keeps its previous visibility.

**Enforcement:** RESTRICTIVE `SELECT` policy `draft plans admin only` on
`public.treatment_plans`, `to authenticated`:

```sql
status is distinct from 'draft'
or public.has_role((select auth.uid()), 'admin'::text)
```

`is distinct from` keeps a NULL status readable (NULL is not a draft).

**Not changed:** INSERT, UPDATE and DELETE policies; `can_access_plan`,
`can_access_plan_by_id`, `can_author_plans`, `can_progress_plans`;
`can_access_patient`; the `soft_delete_hide_from_non_admin` policy.

## Verification (2027-01-01)

- Policy present in `pg_policies` as RESTRICTIVE / SELECT / authenticated.
- Simulated clinic user `aligners@pandentalsurgery.com`
  (`7d693ea7-6d88-4d54-9641-b3be8e6c0946`): 125 plans visible, **0 drafts**.
- Simulated admin `inkd@kdx.8shield.net`
  (`b72d3e24-d263-49bf-b13a-786305362c6a`): 143 plans visible, **1 draft**.
- `access_parity_take` before/after checksums identical
  (permission `91e8e20b90a6720236813baf0d4c3c72`, project
  `54bc604377d86c1b9c09617af84c80d5`) — no other access rule moved.
- 61 test files / 358 tests passed.

## Known consequence

New plans start as `draft`. A non-admin with `design.edit`
(`can_author_plans`) could create a draft but no longer read it back. No such
user exists today — the only `design.edit` holder is the admin. If a designer or
coordinator is ever given plan-authoring rights, they will need an author-owned
draft rule (the table has no author column yet).
