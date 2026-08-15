# Turn 5 — Circle branch in project access (plan only, plus the backfill run first)

## Step 0 — Run Apply on the backfill (must happen before anything else)

Current live state, just checked: 13 records eligible (5 clinics, 7 doctors, 1 lab — all with an organisation), **0 live Circles, 0 memberships, 0 opt-outs**. So Turn 5 would otherwise be tested against an empty table, which proves nothing.

`entity_circle_backfill()` gates every record on `has_role(auth.uid(),'admin')` or `org_lead_of(auth.uid(), org_id)`. A service-role SQL session has no `auth.uid()`, so it would process **zero** records and silently report success. The run therefore happens through the signed-in admin session — the **Apply** button in Workspace Setup → Circles (driven by a browser pass so I can read the returned counts).

Confirmations to report immediately after:

- `select count(*) from circles where source_entity_id is not null and is_deleted=false` → expect **13**
- `select count(*) from circle_members where member_type='user'` → expect **11**
- one `run_id` in `identity_backfill_log`, with `source_table='circles'` rows (13) and `source_table='circle_members'` rows (11)
- **How to reverse it**, exactly: `delete from circle_members where id in (select source_id from identity_backfill_log where run_id = '<run>' and source_table='circle_members'); update circles set is_deleted=true where id in (select source_id from identity_backfill_log where run_id='<run>' and source_table='circles');` — nothing outside those logged ids is touched, and no opt-out rows are written by a reversal (so a later Apply can legitimately re-create them).

Then a fresh parity snapshot `post_backfill`, compared against `post_turn4`. Nothing reads Circles for project access yet, so both checksums must be **byte-identical**. If either moves, I stop and report before touching Turn 5.

## Step 1 — The exact branch, in full, before it is written

`can_access_patient(_user_id, _patient_id)` today is a single `SELECT EXISTS (... patients p WHERE p.id = _patient_id AND ( direct-user-columns OR EXISTS(user_assignments ...) ))`. The new branch is one more `OR` arm inside that same `AND (...)` group:

```sql
OR EXISTS (
  SELECT 1
    FROM public.circles c
    JOIN public.circle_members m ON m.circle_id = c.id
   WHERE c.is_deleted = false
     AND c.source_entity_id IS NOT NULL
     AND c.source_entity_id IN (p.clinic_id, p.lab_id, p.company_id, p.doctor_id)
     AND (
          (m.member_type = 'user' AND m.member_id = _user_id)
       OR (m.member_type = 'entity' AND EXISTS (
             SELECT 1 FROM public.entity_users eu
              WHERE eu.user_id = _user_id
                AND eu.entity_id = m.member_id
                AND eu.removed_at IS NULL))
     )
)
```

Deliberately excluded: `member_type = 'patient'` is not read here. Patient membership in a Circle grants nothing clinical, per the standing decision.

## Step 2 — Position, and why it does not matter

The arm goes **last**, after the `user_assignments` block. Position is cosmetic for correctness: the arms are combined with `OR` inside one `EXISTS`, and every arm is a pure, side-effect-free, `STABLE` read. `OR` short-circuits only as an optimisation, so ordering can change plan cost, never the result. Last is chosen so the cheapest and most common paths (direct user columns, then direct assignments) are evaluated first and the Circle join is skipped for most callers.

## Step 3 — Why it cannot return NULL

Three independent reasons, each sufficient:

1. The whole function is `SELECT EXISTS (...)`. `EXISTS` returns `true` or `false` — never NULL, whatever the rows contain.
2. The new arm is itself an `EXISTS`, so it contributes `true`/`false` into the `OR`, never NULL.
3. `IN (p.clinic_id, p.lab_id, ...)` with NULL entries can yield NULL *per row*, but that only fails to match the row — it cannot make `EXISTS` NULL. `c.source_entity_id IS NOT NULL` is asserted anyway, and the `IN` comparison is `=` against a NOT NULL left side.

The two earlier NULL defects both came from a boolean **scalar subquery** returning no row (`(SELECT ...) = true` → NULL → treated as pass) — not from `EXISTS`. No scalar boolean subquery, no `COALESCE` crutch, is introduced here. The self-test will additionally assert `can_access_patient(...) IS NOT NULL` for a user with no rows anywhere.

## Step 4 — The four zero-project people

Anand rana (doctor), Dharmendrasinh Rana (doctor), Dr. Kavita Kumar (clinic), Whitestone Dental (clinic).

**The Circle branch does not give them a single project.** It grants a patient only when the patient's own `clinic_id` / `doctor_id` / `lab_id` / `company_id` points at the entity whose Circle they belong to. Those four entities have zero patients pointing at them. Zero rows on the left of the join means zero grants. They will see the same empty application afterwards.

The real fix for them is data, not access logic: either projects get attached to those records, or the records are duplicates that should be merged into the ones that do hold projects, or the assignments are stale and should be removed. That is a decision for you, and I will surface it as a named list — not something Turn 5 quietly resolves.

**What the branch does change:** anyone in an entity's auto-Circle now sees that entity's projects, even without a `user_assignments` row. After Step 0 that is 11 memberships across 13 Circles, and those memberships were seeded from `entity_users` — i.e. from who is already linked to the record in Organisations. So the widening follows existing organisational links, and the parity diff below will list every newly granted cell by name before I accept it.

## Step 5 — The exact parity comparison, and the stopping rule

- `access_parity_take('pre_turn5')` immediately before the migration; `access_parity_take('post_turn5')` immediately after. Both cover every `auth.users` × `patients` pair and every `auth.users` × `permissions` triple.
- Permission checksum must be **byte-identical**. Any movement there means I touched something I did not intend, and it is an immediate stop.
- Project cells are compared **cell by cell**, not by checksum, because this branch is expected to grant more:

```sql
select a.granted as was, b.granted as now, count(*)
  from access_parity_snapshots a
  join access_parity_snapshots b
    on b.label='post_turn5' and a.label='pre_turn5' and a.kind=b.kind
   and a.user_id=b.user_id and a.patient_id is not distinct from b.patient_id
 where a.granted is distinct from b.granted
 group by 1,2;
```

Only one transition is permitted: `was=false → now=true`. Every such cell is listed with the person's name, the project, and which Circle granted it, and I report that list.

**Stopping rule, stated plainly: if ANY cell moves from granted (`true`) to not-granted (`false`), I stop and revert the migration immediately, without asking.** Additive means additive. Same for any change in the permission checksum, and same for the total granted count dropping.

Also run before reporting: `circle_integrity_report()` orphan count zero, the extended `circle_turn1_selftest()` harness (currently 27 checks, gaining the NULL assertion and a Circle-grants-project / non-member-does-not pair, run under the identity-switching harness), all test rows cleaned up, and a browser pass as a real Circle member confirming projects actually appear on screen.

No code is written this turn beyond Step 0's Apply run; the branch above is exactly what I will implement once you approve it.
