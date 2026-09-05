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

**Done — 19 Aug 2026. The name branches are deleted, not merely switched off.**

Backfill pass 3 (logged in `identity_backfill_log` as `pass3_noop`, reversible):

- **(a) exact single match → auto-link: 0 rows.** Nothing qualified.
- **(b) blank field, nothing to match: 30 rows** — 16 clinic, 12 lab, 2 doctor.
  `company_name` is null on all 31 projects, so a null `company_id` is correct.
- **(c) review queue: 2 rows**, both already open and both demo data — project
  "Liam Hayes" with `clinic_name = "Demo Clinic"` and `doctor_name = "Dr. Demo"`.
  No entity of any type matches either name, case- and whitespace-insensitively.

All 7 `user_assignments` rows already carry `assignment_entity_id`. Measured over
every login × project pair, the ID branch and the name branch granted the **same
46 pairs**, so the fallback covered zero unique rows.

`can_access_patient` was then rewritten without the `clinic_name` / `doctor_name` /
`lab_name` / `company_name` comparisons, inside a transaction that took a parity
snapshot before and after and would have rolled back on any difference:

| Snapshot | Pairs | Granted | Checksum |
| --- | --- | --- | --- |
| `pre_fallback_delete` | 620 | 93 | `bdd245ef36dc59a801ae373898562c39` |
| `post_fallback_delete` | 620 | 93 | `bdd245ef36dc59a801ae373898562c39` |

Per-login visibility after the change: Inkd Admin 22, Pan Dental Surgery 11,
six ZZ TEST logins 8 each, Dr. Apeksha Anand 3, testkd 1 — unchanged.

Note: `can_read_entity` (the CRM/tenant-boundary predicate) never contained string
matching; it has always been ID-, membership- and Circle-derived.

`app_settings.identity_name_fallback` and `identity_name_fallback_enabled()` are now
inert for project access. The 11 projects carrying `lab_name = "Pan Dental Surgery"`
already had `lab_id` set; only their `clinic_name` is blank.

## Deleted records stop granting (5 Sep 2026, Turn A)

Defect: `can_access_patient` matched `user_assignments.assignment_entity_id` and the Circle
source record without testing `settings_entities.is_deleted`, so deleting a clinic left every
person assigned to it still seeing its projects. `can_read_entity` had the same hole in three
branches (target record, member's own record, same-organisation shortcut).

Live exposure at time of fix: **0** — no soft-deleted entity rows existed, so 0 assignments
and 0 people were affected. Latent, not active.

Both predicates now require the record (and the member's own record) to be alive.

| Snapshot | Project pairs | Granted | Permission pairs | Granted |
| --- | --- | --- | --- | --- |
| `pre_deleted_entity_gap` | 680 | 98 | 1440 | 331 |
| `post_deleted_entity_gap` | 680 | 98 | 1440 | 331 |

Gained cells: 0 (the migration refuses to commit on any gain). Lost cells: 0.
Behavioural proof: each of the 7 live assignments grants 0/4/8/8/8/8/12 projects today and
exactly 0 under the new rule once its record is deleted.

The 2 soft-deleted Circles ("Browser Check Circle", "probe-1786783687953", 15 Aug) had zero
members and zero resources — no access was lost by anyone.
