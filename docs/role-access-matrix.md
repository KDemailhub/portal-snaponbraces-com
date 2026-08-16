# Per-role access matrix — measured, not inferred

Method: each of the 14 TEST WORLD logins signed in for real (email + password,
publishable key, no service role), then read each table through the Data API so
every number below is what RLS actually returned to that signed-in user.
Harness run: 16 Aug 2026.

Cross-tenant stopping rule: the sweep halts immediately if any non-platform-admin
login returns a project row outside the 8 TEST WORLD projects. **It did not halt —
zero foreign rows for all 12 non-admin logins.**

| Login (global role / org role) | Projects | Foreign-org rows | Invoices | Prod. jobs | Tools | Clinical (notes/findings/procs) | `/organisations` |
|---|---|---|---|---|---|---|---|
| owner — admin / owner (clinic) | 30 | 22 (platform admin, see note 1) | 103 | 18 | 2 | 30 (2/20/8) | all 4 orgs |
| admin — admin / admin (clinic) | 30 | 22 (platform admin) | 103 | 18 | 2 | 30 (2/20/8) | all 4 orgs |
| manager — coordinator / manager | 0 | 0 | 0 | 0 | 1 | 0 | own org only |
| doctor — doctor / member | 8 | 0 | 4 | 18 | 2 | 4 (1/1/2) | own org only |
| coordinator — coordinator / member | 8 | 0 | 4 | 0 | 2 | 4 (1/1/2) | own org only |
| clinic — clinic / member | 8 | 0 | 4 | 0 | 2 | 3 (0/1/2) | own org only |
| accounts — accounts / member | 0 | 0 | 3 | 0 | 1 | 0 | all 4 orgs (note 3) |
| sales — sales / member | 0 | 0 | 0 | 0 | 1 | 0 | own org only |
| viewer — user / viewer | 0 | 0 | 0 | 0 | 1 | 0 | own org only |
| lab — lab / owner (lab) | 8 | 0 | 4 | 18 | 1 | 3 (0/1/2) | own org only |
| production — production / member | 8 | 0 | 4 | 18 | 1 | 3 (0/1/2) | own org only |
| designer — designer / member | 8 | 0 | 4 | 0 | 1 | 3 (0/1/2) | own org only |
| dispatch — dispatch / member | 0 | 0 | 0 | 18 | 1 | 0 | own org only |
| agent — customer_agent / member | 0 | 0 | 0 | 0 | 1 | 0 | own org only |

The 8 TEST projects are deliberately shared between the two test organisations
(Northgate is the clinic, Apex is its lab), so both sides seeing all 8 is the
lab↔clinic relationship working, not a leak.

## Failure conditions

1. **Cross-tenant leak — PASS.** No non-admin login saw any row outside the test
   world. Sweep never halted.
2. **Viewer / sales seeing clinical detail — PASS.** Both return 0 notes, 0
   findings, 0 procedures.
3. **A role seeing zero of everything — FAIL for three logins** (report and
   continue, per the stopping rule):
   - `manager` (coordinator / org manager): 0 projects, 0 invoices, 0 jobs, 0
     clinical. It has org authority but no record assignment, so the project
     branch never fires. This is the same "access grants zero projects" defect
     already surfaced in Admin → Data Quality — the manager seat is one of those
     four people.
   - `sales` and `agent`: 0 of everything except one tool. Same cause: no
     assignment, no circle resource.
   `viewer` returning 0 projects is arguably correct-by-design for a viewer seat,
   but it is indistinguishable from the defect above from the user's side, and a
   viewer with nothing to view should not be offered as a seat type.

## Delegation model (`/organisations`)

Every login can reach the page; scoping is what differs. 11 of 14 see exactly
their own organisation. Two platform admins see all four (correct). One finding:

**Note 3 — `accounts` (a plain member, not a lead) can list all four
organisations,** including the two real tenants. It sees only 3 invoices, so no
financial rows leak, but the tenant *list* is readable by a finance member. This
is an organisation-name disclosure, not a data leak. Recorded, not changed in
this session.

**Note 1** — both clinic-side "owner" and "admin" test logins were seeded with the
*global* role `admin`, i.e. platform admins. Their 30 projects / 103 invoices are
therefore correct platform-admin visibility, and they are **not** evidence that
an org owner can see other tenants. The only genuine non-admin org owner in the
test world is `lab`, which sees strictly its own 8 projects and 4 invoices.

## Invite authority — can an org owner grant elevated rights?

Probed live as each owner, with a valid record assignment so the Zero-Access Rule
was satisfied, then cleaned up (6 probe invites deleted).

| Caller | invite a member | invite global admin | invite org owner |
|---|---|---|---|
| `lab` (true org owner, non-platform-admin) | allowed, `pending` | created `awaiting_approval`; **commit refused** — "grants elevated rights and needs platform-admin approval first" | same: `awaiting_approval`, commit refused |
| `owner` (org owner **and** platform admin) | allowed, `pending` | allowed, `pending` | allowed, `pending` |

Verdict: **PASS.** A non-platform-admin org owner can invite members and cannot
grant elevated rights — the elevated invite parks for approval and
`provision_commit` refuses it. The clinic `owner` seat only bypasses this because
it was seeded as a platform admin; that is the seed's choice, not a hole.
