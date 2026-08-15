# Turn 4 — Auto-Circle from Entity

Scope is exactly one thing: a clinic / lab / company / doctor record can own a matching Circle, and the people linked to that record are kept in step with it. No patient membership. No contact with `can_access_patient`. Tools and knowledge only.

## What the user sees

1. **Creating a record** (Settings → Clinics / Doctors / Labs / Companies) gains one checkbox: *"Also create a Circle for this record"*, ticked by default, easy to untick. Ticked → a Circle named after the record appears in that record's organisation, marked as system-made. Unticked → nothing is created, then or ever.
2. **Linking a person** to that record (Organisation membership card) adds them to its Circle. Unlinking removes the membership. Their login, their role and their direct assignments are never touched.
3. **Existing records** get a one-off catch-up run in Workspace Setup → Circles: a **Preview** button lists, before anything is written, every Circle that would be created and every membership that would be added, per record. Nothing happens until *Apply* is pressed. What Apply writes is exactly what Preview showed.
4. **System Circles are visually separable** from hand-made ones — a "Auto" badge in the Circles list, and a note that its membership follows the record.
5. **Retiring an auto-Circle is final.** Once retired it does not come back when the record is next edited or when someone is linked to it. This is tested explicitly, because a system that silently undoes a deliberate deletion is a bug with no visible cause.

## Findings from the live data (before building)

- 13 live records: 5 clinics, 7 doctors, 1 lab. All carry an `org_id`.
- 13 `entity_users` memberships, 11 `user_assignments`, 0 `tool_assignments`, 2 Circles, 0 system Circles.
- **The four dead assignments are real, and confirmed.** Counting live projects per assignment (`patients` matching `clinic_id` / `doctor_id` / `lab_id` / `company_id`) returns zero for exactly four: Anand rana (doctor), Dharmendrasinh Rana (doctor), Dr. Kavita Kumar (clinic), Whitestone Dental (clinic). The link resolves; the record simply has no projects attached. The preview's third section is therefore **"Assignments granting zero projects"**, and it states plainly — in the UI and in the report — that an auto-Circle does **not** fix this: a Circle grants tools and knowledge documents, not projects. Those four still see zero projects afterwards.
- **All 13 records already carry an `org_id`** (0 NULL). But there is no column default and no trigger, so the Settings and InlineEntityCreate paths would produce NULL for every *new* record — and a record with no organisation can never own a Circle. The create path is therefore fixed at the database level: a BEFORE INSERT trigger fills `org_id` from the creator's organisation, or from the only organisation when just one exists. Every create path benefits, rather than patching each screen.

## Technical plan

**Schema (one migration)**
- `circles` gains `source_entity_id uuid references settings_entities(id)` plus a partial unique index on `(source_entity_id)` where `source_entity_id is not null and is_deleted = false`, so a record has at most one live auto-Circle.
- New table `entity_circle_optout (entity_id uuid pk, reason text, created_by, created_at)` — written when an auto-Circle is retired or the box is unticked. Every auto-create path checks it first. This is the anti-resurrection mechanism, and it lives in the database, not the UI.
- `settings_entities.org_id` is already present; the Settings create path does not currently set it, so the auto-Circle helper takes the organisation explicitly and refuses (plain refusal, no crash) when a record has none.

**Logic (security definer, all under existing authority rules)**
- `public.ensure_entity_circle(p_entity_id uuid)` — creates the Circle with `is_system = true, kind = 'entity'` if absent, respects the opt-out, and seeds membership from current `entity_users` (member_type `'user'`). Idempotent; safe to call twice.
- `public.retire_entity_circle(p_entity_id uuid)` — sets `is_deleted = true` and records the opt-out in the same transaction.
- Triggers on `entity_users` (AFTER INSERT, and AFTER UPDATE of `removed_at`, plus DELETE) sync `circle_members` for the record's live auto-Circle only. No-ops when there is no auto-Circle or when the record is opted out.
- `public.entity_circle_backfill_preview()` — returns the three sections above, read-only.
- `public.entity_circle_backfill(p_apply boolean default false)` — same computation; when applying, writes one row per change into `identity_backfill_log` (`source_table`, `source_id`, `column_name`, `old_value`, `new_value`, `matched_on`, shared `run_id`) so the run is reversible and auditable, following the existing pattern.
- Authority: assigning members/resources stays owner / admin / manager; creating and retiring a Circle stays owner / admin — unchanged, enforced by the existing row policies. `can_access_patient` is not read or written by any of the above.

**UI**
- `src/pages/Settings.tsx` — checkbox in the entity form; on create, call `ensure_entity_circle`; on untick, record the opt-out.
- `src/components/admin/EntityMembershipCard.tsx` — no logic change needed (triggers do the sync) plus a line of copy explaining that linking also grants the record's Circle.
- `src/components/circles/CirclesTab.tsx` — "Auto" badge for `is_system`, a note on auto-Circles that membership follows the record, and the Preview / Apply backfill panel driven through `SubmitButton` + `useSubmitGuard`.

## Verification (live SQL under the signed-in harness, then a browser pass)

- `pre_turn4` / `post_turn4` parity snapshots — byte-identical on patient and permission grants.
- Record created with the box ticked → Circle exists, `is_system` true, membership seeded; unticked → no Circle, opt-out row present.
- Link a person to the record → membership appears; unlink → membership gone; login, role and assignments unchanged.
- Retire the auto-Circle, then edit the record and link another person → **no resurrection**, and the new link is a no-op.
- Preview output diffed against what Apply actually wrote — must match row for row.
- Assignments-with-no-membership section reported, with a verdict on whether an auto-Circle resolves each.
- `circle_integrity_report()` orphan count zero; extended self-test harness re-run; all test rows cleaned up.
- Browser pass on Settings, Organisation membership and the Circles tab before I report — SQL alone has missed three real bugs so far.
