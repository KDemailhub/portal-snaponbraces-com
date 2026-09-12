# Workspace Setup: one place to add a person and say what they get

## 1. What this application actually is (and why that must be respected)

Access here is not one setting. It is five separate layers, and the app already
enforces the rules between them in the database — that is the part that must not
be disturbed:

| Layer | What it decides | Where it lives |
|---|---|---|
| Role | What kind of person this is (doctor, lab, clinic, accounts, sales…) | one row per person |
| Role in an organisation | owner / admin / manager / member / viewer | capped so it can never exceed what their role allows |
| Permissions | the tick-box grid of what a role may do, plus per-person exceptions | editable in the app |
| Attached record | a clinic, lab, company or doctor — **this alone decides which projects they see** | assignment |
| Circle | a second, additive way to be given those same projects | circle membership |

Two consequences worth stating plainly:

- **A role by itself shows nothing.** Someone can be a doctor with every
  permission ticked and still open an empty app, because no record is attached.
  That is exactly what happened with Shivani, and it is why the "projects
  visible" number matters more than the role badge.
- **A record's kind does not change the roles offered.** Choosing lab, clinic or
  company only changes which records you can attach; the role list is the same
  fixed list every time. Nothing is secretly derived — so the screen must say so
  instead of implying a link.

## 2. Why it feels cluttered

Nine different screens can change these five layers, several doing overlapping
jobs:

- two different "add a person" screens (the old Create User dialog, and the newer
  Add-a-Person on an organisation, which does role + org role + record + Circle
  in one go),
- a separate Change Role dialog,
- an org-role dialog, an assignment editor, a per-person permission grid,
- a role-permission editor plus a read-only permission matrix that shows the same
  data,
- a Circles tab,
- and Workspace Setup stacking six whole pages inside tabs, each repeating its
  own title.

So the same outcome is reachable four ways, and nowhere does one screen say "here
is everything this person got".

## 3. What I propose

**A. One way to add a person, everywhere.** The newer Add-a-Person flow (role +
organisation role + record + Circle, with the refusal when the result would be an
empty app) becomes the only one. The old Create User dialog is replaced by it on
the People screen, so there is one path, one set of rules, one audit trail.

**B. Say what the choice means, at the moment of choosing.** In that one flow:
- each role shows a one-line plain description and, underneath, "this role can:"
  read live from the permission grid — so you see what you are granting instead of
  guessing from a word;
- the organisation-role list already hides what the person's role can't reach; it
  will also say why ("above their role");
- when a record kind is picked, a line states plainly that the kind changes which
  records you may attach, not which roles are available;
- before saving, a "what this person will get" summary: role, organisation role,
  record attached, Circle, and the number of projects they will actually see —
  from the same function the database uses.

**C. One person page instead of five dialogs.** Opening a person leads with the
live **projects visible** number, not the role badge. At zero, it distinguishes
"no record attached" from "linked to X, which has no projects yet" rather than
merging two different problems. Immediately below it, every person page says:

> What someone sees comes from the record attached to them, or a Circle they are
> in. Their role decides what they can do with it, not what they see.

The five layers then appear on one panel, each with an Edit button that opens the
existing guarded dialog unchanged. Nothing is rewritten; it stops being
scattered.

**D. Workspace Setup becomes organisation-centred.** The front door shows one
card per organisation with its real state — owner named, people added, at least
one person who can actually see projects, modules chosen, records count — and
every unfinished item is a button into that organisation's matching tab. The
platform-wide screens (permissions, records catalogue, identity links, Circles)
move to a collapsed "Advanced" row. Advanced is not a hiding place: every item
remains searchable and reachable within two clicks from Workspace Setup. A page
shown inside another page hides its own title, so one screen shows one heading.

**E. The permission grid gets an entry point from where roles are chosen**, so
"what does accounts get?" is one click from the place you pick accounts, and the
read-only matrix stays as the side-by-side comparison.

## 4. Selected direction

**Option 3 — Consolidate + one person page: A + B + C + D + E.**

This fixes both halves of the problem: one truthful way to create someone, and
one place afterwards to see what that person actually has. The person page is
the main answer; creation consolidation alone would still leave admins assembling
the result from several dialogs.

**Not recommended:** deriving roles from the record kind (e.g. lab records only
offering lab-ish roles). It reads as helpful, but a lab's accountant or
coordinator is a real case, and hiding roles would quietly block legitimate
setups. Better to describe the roles well than to hide them.

## 5. Wiring rules — no gaps, no duplicates

- No schema change, no new access logic, no new grant path. Every number comes
  from the existing access functions (`can_access_patient`,
  `user_visible_project_count`, `assignment_grant_preview`, `org_role_cap`).
- Writes keep going through the existing guarded functions (`set_org_role`,
  `set_user_assignment`, provisioning) — the caps and the "no ownerless
  organisation" and "no zero-access add" rules stay where the database enforces
  them.
- Every current route keeps working, `?tab=` deep links included. Nothing becomes
  orphaned: anything leaving the front door is reachable from the organisation
  page or the Advanced row, in two clicks or fewer, and is represented in search.
- One implementation per idea: the setup-order component gains an organisation
  mode rather than a copy; the role descriptions live in one shared place used by
  every dialog; the collision warning stays the single existing component.
- Role gating unchanged: platform admin sees every organisation, an owner/admin
  only theirs, and the database refuses the rest regardless of what the screen
  shows.
- Every organisation-card completion state and every person-page project count
  calls `user_visible_project_count`; no fifth interpretation of access is added.

## 6. Build order — one approved turn at a time

### Turn 1 — Shared truth, no navigation change
- Create one shared role vocabulary used by every role selector: plain name,
  description, and live permission summary from the existing permission rows.
- Add the explicit record-kind sentence wherever role and record are selected.
- Add tests proving all selectors use the same vocabulary and record kind never
  filters role choices.
- Stop and report before changing creation or navigation.

### Turn 2 — One add-person path
- Point every Add Person entry at the guarded organisation-aware flow.
- Preserve the old entry URLs/buttons during migration, then remove the old
  implementation only after a repository-wide caller check proves it unreachable.
- Exercise add-with-access, zero-access refusal, and parked behavior.
- Stop and report.

### Turn 3 — Person access page
- Add the person page, led by `user_visible_project_count`.
- Distinguish "no record attached" from "attached record/Circle currently has no
  projects" using existing assignment and Circle rows; a failed read must never
  appear as zero.
- Show the required plain-language model sentence and the five access layers;
  reuse the existing edit dialogs and guarded writes.
- Link every existing people list to this page; verify it is also searchable.
- Stop and report.

### Turn 4 — Organisation-centred Workspace Setup
- Replace stacked full pages with organisation cards and direct next-action links.
- Calculate project-access readiness only through `user_visible_project_count`.
- Put platform-wide destinations in Advanced while preserving search and a maximum
  of two clicks; add a reachability test for every destination.
- Keep all standalone routes and deep links intact.
- Stop and report.

### Turn 5 — Close the loop
- Add permission-grid links beside role choices and retain the side-by-side matrix.
- Run platform-admin and organisation-owner walks, route/reachability checks,
  focused regression tests, guards, typecheck and build.
- Compare final parity to the Turn 1 snapshot. Stop if any access cell changed.

## 7. Verification across all turns

- Walk `/workspace-setup`, People and an organisation as a platform admin and as
  a non-admin organisation owner; confirm only permitted organisations, tabs and
  role options appear.
- Add a person through the single flow: with a record (saves, count > 0) and
  without one (refused or parked, as today).
- Access-parity snapshot before Turn 1 and after Turn 5 — counts and fingerprint
  must be identical, since this is presentation and consolidation only.
- Prove every Advanced destination is searchable and reachable within two clicks.
- Prove every access-read failure is named and retryable, never rendered as zero.
- Typecheck, build, existing tests, repo guard scripts, and a re-read of the live
  role/permission rows to confirm nothing was written by accident.

## 8. Deferred (named, not hidden)

- Re-parenting a record to another organisation — access-bearing, needs its own
  turn with a parity snapshot.
- Custom roles beyond the built-in list: supported by the data model already;
  exposing creation more prominently is a separate decision.
- Email fan-out work stays untouched for your other workspace.
