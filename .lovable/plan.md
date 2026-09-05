# "Add a person" flow — proposal (item 1)

One screen on the People tab that does the whole job: login, global role, organisation role,
record assignment, Circle membership — with the "projects they will see" number live, and the
same refusal the database already enforces when that number is zero.

Nothing here changes who can see what. The rules stay exactly as they are; the screen only
makes the existing rules visible and reversible.

## Who can use it

**Platform admin and organisation owner/admin — recommended.** Reasoning: the guard that
matters is already in the database (`provision_invite` runs the zero-access pre-check,
`provision_commit` re-asserts effective access and rolls back on zero), and elevated invites
already route to `awaiting_approval` for platform-admin sign-off. So letting an owner add
people cannot manufacture access their own org does not have. Limits for an owner:
- only their own organisation, only records belonging to it,
- global role offered is capped by their own (existing org-role cap rule),
- granting `admin`, or `owner` of the org, still goes to `awaiting_approval`.
Viewers and members: read-only, as today.

## Edit: what follows, what goes stale

Verified against the live database, not migrations.

| Change | Follows automatically | Does not follow |
| --- | --- | --- |
| Assignment record swapped | Project visibility (`can_access_patient` reads `assignment_entity_id` live) | The stored `assignment_value` name string on the row; inbox/notification lists cached in the open tab until refresh |
| Global role changed | Permissions, menus, `user_visible_project_count` | Rows already written with the old role in audit/attribution (correct, by design) |
| Org role changed | Org-scoped screens, invite rights | Nothing found |
| Circle membership changed | Project visibility via the Circle branch | Nothing found |
| Record **renamed** | Everything — access is by id today (0 of 7 assignments rely on a name) | The historical name copy on the assignment row, and the name fallback path if it is ever switched on. This is the failure you lived; it is fixed at the root, and the screen will keep the copy in step so it cannot come back |
| Record **soft-deleted** | Disappears from pickers | **Assignments to it keep granting access silently** — the access check does not test the record's deleted flag |
| Circle **soft-deleted** | Access drops immediately | Drops *silently* — 2 deleted Circles exist today; nobody was told |

Two fixes in scope, both presentation/consistency only, neither touching the access rules:
1. On rename, update the assignment's stored name copy so the two can never disagree.
2. Warn, on the screen, when a person's only link is a deleted record or Circle.

## Delete: refuse or warn, never silent

Live foreign-key behaviour, so the warnings name real consequences:

- **Remove a person** — their assignments and memberships go with them (cascade). Their
  authored history stays. Warning lists what they were the only link for; if they are the
  last owner of the organisation, refuse and name who else could take it.
- **Delete a record (clinic/lab/doctor/company/vendor)** — refuse when it is in use, and say
  what by: projects, invoices, cases, appointments, vendor orders all lose their link
  (`SET NULL`), and its **rate card and finance terms are deleted outright** (`CASCADE`,
  1 rate card exists). Offer the alternatives: rename, merge into another record, or archive.
- **Delete a Circle** — warn with the count of people who lose project access, and list them.

Every one of these gets a preview count before the button commits, in the same style as the
existing zero-access refusal.

## Inline creation stays deliberate

Typing "Northgate" that matches nothing shows: *No clinic matches "Northgate".* with a
**Create clinic "Northgate"** button — a second, separate click, never a side effect of
submitting the form. And the two guards stay independent:
- creating a record never satisfies the zero-access guard, because a brand-new clinic has no
  projects, so the preview count stays 0 and Provision stays refused;
- the person is only creatable once the preview is above zero, or the admin explicitly
  chooses "create with no access yet", which is recorded as such and shows on the
  reconciliation list rather than passing as a normal add.

That way a fresh clinic can be set up, but nobody can be quietly created broken.

## Build shape

- One dialog, four steps in a single scroll: Person → Role → Record → Circle, live preview
  chip at the bottom, existing `provisionOrgMember` server path unchanged.
- People list gains: projects-visible count per row, warning chip for stale/deleted link,
  Edit and Remove with the previews above.
- Parity snapshot taken before and after the turn; if any cell moves, it is reported per
  person with the reason.
