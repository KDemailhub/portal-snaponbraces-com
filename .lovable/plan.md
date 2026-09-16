# Make the access layer visible — findings, corrections, and four proposals

Investigation only. Nothing is built in this turn. Read live from the database and the code today.

## 1. Corrections to your framing (checked, not assumed)

**The number is not 26 of 31.** Live count: 28 projects, one of which is the archived John Does billing shell and one the locked test project, so 27 working projects. Of those, **6 real projects are reachable by nobody but the platform administrator**: Anisa Omary (Empire Dental Clinic); Safa Juma, Evergrace Muvara and Priscilla Zengeni ×2 (The Esthetic Zone); Fatima Rashid (Elite Dental Clinic). The other 21 each reach at least one working person — Pan Dental's 14 reach aligners@pandentalsurgery.com, Apeksha's 5 reach her, Sample reaches the coordinator. So the access layer is not unpopulated; it is populated for two organisations and empty for three clinic records that have no login attached.

**Your architectural reading is right, with one addition.** Access is derived: a project points at a clinic/doctor/lab record, a person is attached to that record (assignment) or is in that record's Circle, and the overlap is computed by one function, `can_access_patient`. A new case therefore arrives correctly shared with nobody maintaining a list — and a record with no attached login looks perfectly healthy while granting nothing. The addition: the missing link is almost always at the **record → login** step, not the project → record step. All 6 invisible projects have a valid clinic record and a valid Circle; what is missing is a login inside it. That is a single, checkable condition, which is good news for making it visible.

**Bundle question 1 — "Treating Doctor grants no clinical write" is wrong.** Live grants for `doctor`: clinical view, create, edit, approve, assets view/create/download, invoicing view/create, sharing manage. So a Treating Doctor bundle does include clinical writing, and the bundle description should say exactly that.

**Bundle question 2 — Read-only Observer.** The global `user` role holds no clinical permission at all (assets view/download, communications, storefront, tools view). `viewer` holds only assets view and production view. So neither carries clinical.view; a Read-only Observer built on `viewer` is genuinely read-only, but too thin to be useful — it cannot open Projects or Plans until those page switches are added to it. That is a deliberate choice to make when we build the bundle, and it should be stated on screen.

## 2. The four ideas, answered

### a. Coverage map — fits, and is the highest value
Nothing does this today. `ZeroAccessPeoplePanel` answers the mirror question (people with no projects); no surface answers "this record holds 5 projects and 0 people can reach them".

Cost, honestly: `user_visible_project_count` does **not** invert cheaply. It loops `can_access_patient` per project, so a coverage map written naively is projects × people — 243 evaluations today, ~18,000 at 300 projects and 60 people. That is the wrong shape. The right shape is one set-based, read-only function that produces the same edges directly from the three sources (owner columns, live assignments, Circle membership) as `(project, person, route)` rows — cost proportional to rows, not pairs, and indexable.

Keeping one definition: the display function must be proved equal to the authority, not merely similar. So it ships with a self-test that compares its edge set against `can_access_patient` for every pair at current scale and fails loudly on any difference. If they ever diverge, the page refuses to show a number rather than showing a wrong one.

### b. "Who can see this?" on a project — same computation, reversed
It is the same edge set filtered by project, so it costs one small query per project page and needs no second definition. It should print the route beside each name ("Apeksha — via doctor record", "you — platform administrator") and say plainly when the answer is only the administrator. Note one honesty point: administrators bypass `can_access_patient` entirely (their count short-circuits to "all projects"), so admins must be listed as a separate line, not as an edge.

### c. Show the route, not just the number — needs the new function, then it is free
Today `PersonAccess` shows a single number from `user_visible_project_count`; the route is not distinguished anywhere, because `can_access_patient` returns one boolean over three OR branches. Once the edge function exists, "35 — 20 via clinic record, 15 via Circle, 3 as owner" is a group-by on the same rows. No new access logic.

### d. Preview before saving — partly exists
`assignment_grant_preview` already exists and the add-person flow uses it. Deletion previews exist for entities, circles and organisations. **No preview exists** for adding or removing a Circle member, for editing an existing assignment, for changing a Circle's source record, or for attaching a login to a record. Those are exactly the actions that move patient visibility. Each can be previewed with the same edge function: "this adds 4 projects for 2 people" before the save, computed read-only.

## 3. What I would add that you did not ask for

**A link-integrity register, in the same shape as the unbilled register.** The coverage map shows the state; this shows the *fault*: records with projects but no attached login, records with an attached login whose account is disabled, projects whose clinic/doctor/lab field is a name string with no record link, and Circles with zero members. Those four rows are every way a project goes quietly invisible. It belongs on the existing health/data-quality surface, each row linking to the one screen that fixes it.

**Catch it at creation, not at audit.** When a project is saved against a record that nobody can reach, the save should say so on the spot ("nobody but an administrator will see this case — attach a person to The Esthetic Zone"). That is a warning, not a refusal, and it is what stops the next six from accumulating. This is the one item that touches a write path, so it is its own turn.

## 4. Where each thing lives — no new tabs

| Idea | Existing surface |
|---|---|
| Coverage map | Records catalogue (Settings) as a column set + a register card on the health page |
| Who can see this? | Project page, in the existing right-hand rail |
| Route breakdown | Person page, replacing the bare number |
| Previews | Inside the existing assignment, Circle-member and org-role dialogs |
| Link-integrity register | Existing data-quality/health page |
| Creation-time warning | Project create/edit form (separate turn) |

## 5. Recommendation and order

Making the derived model visible is the right fix — the alternative (maintaining explicit lists) would throw away the property that new cases share themselves correctly. Suggested order, one turn each:

1. The edge function + equality self-test (no UI). Read-only.
2. Coverage map columns + link-integrity register.
3. "Who can see this?" on the project page.
4. Route breakdown on the person page.
5. Previews in the three access-changing dialogs.
6. Creation-time warning (touches a write path; own turn, parity proof).

Everything above is read-only except item 6. If any step turns out to need an access rule changed, I stop and report instead of changing it.

## Technical notes

- New function `public.access_edges(_patient uuid default null, _user uuid default null)` returning `(patient_id, user_id, route text)` — three UNION ALL branches mirroring `can_access_patient` exactly (owner columns; live `user_assignments` with the deleted-record and expiry filters; `circle_members` via user or entity membership with the same is_deleted filters). SECURITY DEFINER, locked search_path, admin/org-lead read gate identical to `user_visible_project_count`.
- Equality proof: a `access_edges_selftest()` comparing `bool_or(edge)` per pair against `can_access_patient` across all pairs; the register card refuses to render a number if the self-test fails.
- Index check before shipping: `user_assignments(user_id, assignment_type, assignment_entity_id)`, `circle_members(circle_id, member_type, member_id)`, `patients(clinic_id/doctor_id/lab_id/company_id)`.
- Admin visibility stays a separate line in every surface, since admins short-circuit the predicate.
- Guards: `lint:soft-delete` (80 vs 78) and uncapped queries (249 vs 240) are currently above baseline from recent work; those files get fixed rather than the baselines raised.
- Sections A–D of the approved plan (export, cleanup, bundles, fixing the 6 invisible projects) stay queued and run in your stated order after you pick the scope here.
