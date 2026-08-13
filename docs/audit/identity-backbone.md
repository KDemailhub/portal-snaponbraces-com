# Identity Backbone (Part J)

Goal: clinic / doctor / lab / company references stop being free-text names and
become real foreign keys, without breaking existing access or losing the typed
names.

## What exists now

| Concern | Before | Now |
| --- | --- | --- |
| Tenant identity | implicit | `organisations` (one default row), `settings_entities.org_id` |
| Party registry | `settings_entities` (names only) | same table + `is_tenant`, `is_vendor`, `entity_code`, unique name per type |
| Person ↔ login | none | `entity_users` (login optional) |
| Doctor ↔ clinic | implied by name | `entity_affiliations` (many clinics, validated by trigger) |
| Project links | `patients.clinic_name` … | `patients.clinic_id / doctor_id / lab_id / company_id` (names kept) |
| Case request | `clinic_name` | `+ clinic_id, doctor_id, lab_id` |
| Appointment | `provider_name` | `+ doctor_entity_id` |
| Invoice client | derived from name | `invoices.client_entity_id` |
| Procedure clinician | `provider_id` → auth user | `+ performed_by_entity_id` → entity record |
| Assignments | `assignment_value` (name) | `+ assignment_entity_id`, type-checked by trigger |

## Backfill (Pass 1, exact matches only)

- 50 links written, all recorded in `identity_backfill_log` (reversible).
- Nothing was guessed: names matching zero or multiple records went to
  `identity_review_queue` instead.
- Result: 6/6 clinics, 19/20 doctors, 10/10 labs, 6/6 invoice clients linked.
- 3 items remain open, all demo data ("Demo Clinic", "Dr. Demo") with no
  matching record — resolvable from **Admin → Identity Links**.

Note: the first attempt updated all four project columns in a single statement.
Postgres applies only one data-modifying CTE per row, so projects needing more
than one link silently kept just one. The passes now run one column at a time.

## Access parity (blast radius)

`can_access_patient` is now ID-first with a name fallback behind
`app_settings.identity_name_fallback`.

Across all 286 user × project pairs:

| Grants by name (old) | Grants by id (new) | Lost if fallback off | Gained |
| --- | --- | --- | --- |
| 26 | 26 | 0 | 0 |

So the fallback can be switched off with no access change once the review queue
is clear. `public.access_snapshot()` (admin only) reproduces this matrix on
demand, with a per-pair reason (`owner`, `assignment_id`, `assignment_name`).

## Staying correct

Triggers resolve links on every insert/update of the name columns
(`patients`, `case_requests`, `appointments`, `user_assignments`). If a name
resolves to zero or several records, the row lands in the review queue rather
than being linked to a guess. Clearing a name clears the link.

## Turning the name fallback off

1. Clear **Admin → Identity Links**.
2. Set `app_settings.identity_name_fallback` to `false`.
3. Re-run `select * from public.access_snapshot()` and confirm the grant count
   is unchanged.
