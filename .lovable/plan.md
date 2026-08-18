# CRM Tenant Scoping — one boundary, three parts

Today, measured live: `settings_entities` has a `SELECT` policy `USING (true)`, so every
authenticated login reads all 16 entity records including emails. `case_requests` has
`Staff can read case requests` with `USING (has_role(sales) OR has_role(customer_agent) OR
has_role(coordinator))` — no row predicate at all, so all 28 inquiries are visible to those
roles regardless of any org, assignment or Circle link. The Inquiry funnel is a plain
`select status from case_requests` and inherits whatever those policies allow, which is why
a 0-project login sees the full funnel.

## What gets built

### (a) Entity read predicate — `public.can_read_entity(_user, _entity)`
One SECURITY DEFINER, STABLE helper, `search_path = public`, so all four surfaces share one
definition (Rule: one definition of visibility). An entity is readable when any of:

1. viewer is a platform admin (`has_role(uid,'admin')`) — deliberate exception, sees all 16;
2. viewer is a live member of that entity: `entity_users` row with `removed_at IS NULL`;
3. viewer is assigned to it: `user_assignments.assignment_entity_id = entity.id`, or a
   name-match on `assignment_value` for the legacy text assignments, unexpired;
4. Circle-derived: the entity is a `circle_resources` row, or the `source_entity_id` of a
   circle, where the viewer is a `circle_members` member;
5. same-org: `entity.org_id` is an org where the viewer has a live `entity_users` row
   (this is what keeps org A staff seeing org A's directory and not org B's).

Then replace `Authenticated can read entities USING (true)` with
`USING (public.can_read_entity(auth.uid(), id))`. `Admins can read entities` and
`Admins can manage entities` stay untouched.

### Case-creation safety (the exception that must survive)
Verified before writing the predicate: `CaseSubmission.tsx:856-863` already branches — admins
pick from the full `settings_entities` list, non-admins pick from their **assignment-derived
name list**, not from the table. So the picker for non-admins does not depend on the broad
read. Two follow-ups so nothing silently degrades:

- `useEntityDirectory` (name → id resolution for chips and identity links) stays as-is; rows
  the viewer cannot read simply resolve to `null` and the chip renders as text instead of a
  link. It never blocks a save.
- Case creation is then proven end-to-end after the change: submit a case as `test.sales`
  through a real signed-in session and confirm the clinic/doctor/lab names resolve and the
  row lands with the right `clinic_id`/`doctor_id`.

If that proof fails, (a) is rolled back in the same turn and reported unfinished — (b) and
(c) ship regardless.

### (b) `case_requests` staff read
Drop the unconditional role check. Replace with a scoped version: staff roles read a request
when it is theirs (`user_id = uid`), when its patient is accessible
(`can_access_patient`), or when its `clinic_id` / `doctor_id` / `lab_id` (falling back to the
legacy `clinic_name` / `doctor_name` / `lab_name` text) points at an entity the viewer can
read via `can_read_entity`. Admins keep the existing `Users can read accessible case requests`
path, which already short-circuits on `has_role(admin)`. Insert / update / delete policies are
not touched, so nobody loses the ability to create or edit their own inquiry.

### (c) Inquiry funnel
The funnel is one RLS-bound query, so scoping (b) scopes the funnel with no logic change. The
footer label changes from `Filtered by RLS · live counts` to a statement that is true after the
change — "Scoped to your organisation · live counts" — and the header keeps "Inquiry funnel".
No relabel-to-"All inquiries" fallback needed, because it is genuinely a predicate change.

## Verification (Turn 5 standard)

1. `access_parity_take('pre_crm_scoping')` before any DDL; `post_crm_scoping` after, with
   per-cell attribution diff.
2. Direction check: every changed cell must move **true → false**. Any `false → true` cell
   stops the turn and gets reported, not shipped.
3. Measured counts per real signed-in session (server-minted tokens, same method as the last
   pass) for `test.sales`, `test.agent`, `test.coordinator`, `test.admin` — entities visible,
   staff profiles visible, `case_requests` visible — presented as the same table as before so
   the numbers can be compared row by row against today's uniform 16 / 7 / 28.
4. Case creation proof as described above, including the resolved entity ids.
5. Platform admin re-count: must still be 16 entities and 28 requests.
6. Guards: `lint-schema-drift`, `lint-uncapped-queries` (243), `lint-soft-delete` (77), `tsgo`.
7. `docs/PRODUCTION-STATUS.md` updated with the measured before/after table.

## Technical notes

- Two migrations: one creating `can_read_entity`, one swapping the two policies, so the helper
  exists and is testable before any grant moves.
- `profiles` visibility is **not** in scope this turn; if the staff-profile count stays at 7 for
  every role, that is reported as a known remaining gap rather than quietly fixed.
- `@dummy.local` entity emails are left alone (separate clean-up item).
