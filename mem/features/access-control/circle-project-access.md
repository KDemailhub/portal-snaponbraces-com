---
name: Circle branch in project access
description: can_access_patient has an additive Circle branch (Turn 5); entity auto-Circles grant that entity's projects; patient membership grants nothing
type: feature
---
`public.can_access_patient` has a final additive `OR EXISTS` arm: a live Circle with
`source_entity_id IN (p.clinic_id, p.lab_id, p.company_id, p.doctor_id)` whose
`circle_members` contains the user (member_type 'user', or 'entity' via live `entity_users`).

Rules:
- `member_type = 'patient'` is deliberately NEVER read for project access.
- The branch is additive only. Any change to can_access_patient must be proven with
  `access_parity_take('<label>')` and a cell-by-cell diff; ANY true→false cell = immediate revert,
  and on current data ANY false→true is also a defect to investigate (every Circle member already
  holds a matching user_assignment).
- Baseline checksums: permission `b2160a36f2cd390bf74e9cb6c056624e`, project `4e6334c81f81502a7c424dd1deff8fe1` (199 + 48 granted).
- Self-tests: `circle_turn1_selftest()` (27) + `circle_turn5_checks()` (5). Both admin-only, must be
  run from a signed-in admin session (auth.uid() based), not from a service-role SQL session.
- The four zero-project people (Anand rana, Dharmendrasinh Rana, Dr. Kavita Kumar, Whitestone Dental)
  are a DATA problem: their entities hold no projects. Circles do not and must not fix that.
