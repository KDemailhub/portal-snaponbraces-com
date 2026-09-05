# "Add a person" — one guided flow (proposal, nothing built)

## The dependency order today (invisible)

organisation → entity (clinic/lab/doctor/company/vendor) → login + global role →
org role (`entity_users`) → assignment (`user_assignments`) → optional Circle
(`circles` / `circle_members`). `provision_commit` refuses the whole thing when
`provision_preview_access` returns 0 projects — that refusal is what stopped 9 of
14 broken test logins.

## Proposed shape: five steps, one dialog, no navigation away

```text
[1 Organisation] [2 Record] [3 Person] [4 Access] [5 Circle (optional)]
        pick/create        pick/create      email+roles    live count    opt-in
```

- Steps are a stepper inside the existing People tab dialog, not a new page.
- Every step shows what it will create as a running "will be created" list at the
  bottom, with a remove (x) per line. Nothing is written until Save.
- Save is a single transaction (extend `provision_commit`) so a refusal leaves
  nothing behind — no half-made org or orphan entity.

## How inline creation stays visible and deliberate (and the guard stays real)

1. Search-first. Typing filters existing records. Creation is never the default
   selection and never happens on blur, tab or Enter.
2. Explicit prompt: `No clinic matches "Northgate". Create a new clinic
   "Northgate"?` with a Create button the user must press. Pressing it adds a
   pending line to the "will be created" list — still not saved.
3. **The guard is not evaluated against pending creations.** The "projects
   granted" count in step 4 is `provision_preview_access` run against the
   *chosen* records only; a brand-new entity contributes 0 by definition, so the
   count will read 0 and Save stays refused — exactly as today. Creating an
   entity can therefore never satisfy the guard.
4. When the count is 0 the dialog says why and offers the two honest routes:
   pick an existing record that has cases, or save the person as
   **pending-access** (login + roles + org membership, assignment deliberately
   empty, flagged on the People list as "no access yet"). Pending-access is an
   explicit, labelled, reversible state — not a silent zero-access user.

So: inline creation solves *ordering*, never *authorisation*. Those stay separate.

## a. Can an org owner use this?

Recommend: **yes, with a narrower step 2.** Owners may create clinic / doctor /
vendor records **inside their own org** (`org_id` forced to their org, never
null, never another org). They may not create: `company` records, global
(`org_id is null`) records, other organisations, or elevated global roles — those
continue to park for platform-admin approval as they do now. Reasoning: the risk
in an entity row is not its existence, it is the access it can carry; a
same-org-scoped entity grants nothing until an assignment points at it, and that
assignment is already capped by org role. Blocking owners from creating records
just moves the bottleneck to a support ticket and produces the name-typo
duplicates the identity backbone was built to remove.

## b. What happens on edit

Follows automatically:
- assignment change → `user_visible_project_count` / `provision_preview_access`
  are computed live, so the People list count is correct on next read;
- `can_access_patient` is evaluated per request, so project visibility changes
  immediately;
- `entity_users` change → `entity_users_sync_circle` keeps Circle membership in
  step;
- org role change → `org_role_of` / `my_org_roles` are functions, so no cache.

Goes stale / does not follow (must be shown as consequences in the edit dialog):
- **name strings already copied onto records** — anything written before the
  identity backbone still carries a name, not a link;
- **historical attribution** — `procedure_records.performed_by_entity_id`,
  invoices, contribution claims and frozen rate cards keep the old party
  deliberately; changing an assignment must not rewrite money history;
- **`member_invites` already sent** carry the old role until re-issued;
- **open tabs / offline snapshot** in the person's own browser until reload;
- **Circle membership added manually** (not derived from `entity_users`) is not
  removed when the assignment moves — this is the real silent-stale item.

## c. What happens on delete (the island problem)

| Removing | Today | Should happen |
|---|---|---|
| a person | membership soft-removed (`entity_users.removed_at`); assignments remain; their authored notes/claims keep `user_id` | Keep as-is, but **warn with counts** ("owns 3 open claims, 2 assignments") and require a named successor for anything still open |
| an entity | `ON DELETE SET NULL` on ~14 tables — patients, invoices, appointments, procedure attribution, vendor orders all silently lose their party; `entity_users`, `entity_affiliations`, `fee_schedules`, `party_finance_terms` hard-cascade | **Refuse hard delete** when any of those references exist. Offer *archive* (hide from pickers, keep links) plus optional *merge into <named record>* |
| a Circle | `circle_members` / `circle_resources` cascade; people lose Circle-derived project access with no notice | Refuse while resources are attached; otherwise **show who loses access to how many projects, then confirm**, and log it as an access change with a parity snapshot |

In all three cases the rule is: a refusal or a warning that **names the
alternative record**, never a silent SET NULL.

## d. Where it lives

Make the **People tab smarter** — no sixth tab. "Add person" opens this stepper;
Records / Circles / Access tabs stay as the browse-and-repair surfaces they are
today and gain "used by N people / N projects" counts so deletion consequences
are visible before anyone opens a delete dialog.
