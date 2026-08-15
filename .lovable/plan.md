# Turn 2 — The Circle admin screen

One turn. Create, rename, soft-delete a Circle; add and remove members with a
two-pane picker. No resources — that is Turn 3.

## What I found before planning (verified, not assumed)

Two things need saying, because they change the work:

**1. A manager currently cannot see a Circle at all.** The read policies from
Turn 1 (`circles_read`, `circle_members_read`) allow only platform admin and
org *leads* (owner/admin). The write policy on members already correctly
includes manager. So as it stands a manager may write member rows they can
never read — the screen would show them an empty list. Turn 2 widens the two
read policies to include manager, and leaves the create/rename/delete policies
exactly as they are (owner/admin only). This is a small, deliberate policy
change and it is the reason a parity snapshot pair matters this turn.

**2. There is no two-pane picker in the codebase to reuse.** The closest thing
is `UserMultiPicker` (one searchable list plus removable chips underneath) used
by the roles screen. It is a users-only picker wired to `profiles_public` and
cannot list entities, so it does not fit. I will build one shared
`TwoPaneMemberPicker` and reuse `UserMultiPicker`'s proven internals — the
same search box, type tabs, `ScrollArea` list rows, avatar/role/tag layout and
50-row cap — rather than inventing a new visual language. It goes in
`src/components/circles/` as a general component so Turn 3 (resources) can use
the same one instead of a second picker.

## Authority — enforced in the database, not the screen

| Who | See tab | Add / remove members | Create · Rename · Delete |
|---|---|---|---|
| Platform admin | yes | yes | yes |
| Org owner / org admin | yes | yes | yes |
| Org manager | yes | yes | **refused** |
| Everyone else | no | no | no |

A manager calling the API directly is refused create, rename and delete by the
row policies themselves. Delete is a soft delete (`is_deleted = true`), so it
runs as an UPDATE and is covered by the same owner/admin-only update policy —
a manager cannot soft-delete either.

## Screen

New **Circles** tab in Workspace Setup, shown when you are platform admin or
hold owner/admin/manager in at least one organisation.

- Circle list per organisation, each row: name, kind, member count, and for a
  lead the rename and delete actions. Soft-deleted circles are filtered out.
- Selecting a circle opens the two-pane picker: **Available** left,
  **In this circle** right, with one search box and a type filter of
  `User` / `Entity` / `Patient`. Patient is visible but disabled, with a
  tooltip: "Patients join Circles in a later turn."
- Every mutating action uses `SubmitButton` with `useSubmitGuard`. For a
  manager, Create / Rename / Delete render in the existing `notPermitted`
  state — visible, locked, with a reason on hover — rather than hidden, so the
  boundary is legible instead of mysterious.

## Verification, live SQL, failing-first

1. `pre_turn2` / `post_turn2` parity snapshots. Expected: byte-identical. The
   read-policy widening grants manager sight of Circles only; it touches no
   project or module permission, so any difference is a bug and I will stop.
2. Manager proof at the database level: as a manager, one member insert
   succeeds, and create, rename and soft-delete are each refused. Run before
   the policy change too, to show the refusals are real and not accidental.
3. A non-lead, non-manager account reads zero circles.
4. Admin → Data Quality Circle orphan check reads zero after test rows are
   removed.
5. `circle_turn1_selftest()` re-run, still 8 of 8, proving Turn 2 broke nothing.

## Technical notes

- Policy change: replace `circles_read` and `circle_members_read` predicates
  with `has_role(admin) OR org_role_of(...) IN ('owner','admin','manager')`.
  No change to insert/update/delete policies.
- Soft delete follows the documented convention: `is_deleted` boolean, every
  read filters `is_deleted = false`, and `scripts/lint-soft-delete.mjs` gets
  `circles` added to its table map so a future query that forgets the filter
  fails the lint.
- Member counts come from one grouped count query on `circle_members`, not
  N per-row queries.
- Files: `src/components/circles/CirclesTab.tsx`,
  `src/components/circles/TwoPaneMemberPicker.tsx`, one tab added to
  `src/pages/WorkspaceSetup.tsx`, one line in the soft-delete lint map.
