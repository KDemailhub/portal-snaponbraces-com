# Delegation: hand work to a person, and track it

## Short answer

Yes, this application is suitable — most of the plumbing already exists. What is
missing is that delegation lives in only a few places, the person you hand work
to is not told, and there is no single screen showing "what I gave out" or "what
I owe".

## What already works today (checked in the live workspace)

- A project can carry **tasks** with a title, description, person, due date and
  status. You create them on the project page and in the visit close-out step.
- A **journey** (a sequence of steps) has an owner, and each step can have its
  own person and due date.
- **Production jobs** carry a designer and a technician; aligner treatments
  carry a designer; an expense carries a person.
- The personal work list (Inbox) already gathers: journey steps assigned to me,
  tasks assigned to me, alerts aimed at me or my role, overdue aligner changes,
  and booking or reschedule requests I am responsible for. So a handed-over task
  does surface to the assignee.

## The real gaps

1. **Silence on hand-over.** Creating or reassigning a task writes the record
   and stops. No bell, no email. The assignee only finds it if they open the
   Inbox.
2. **Only two things can be delegated properly.** A plan, a phase, a plan
   section, a case request, a lab lot or a vendor order has no "person
   responsible" field at all, so those cannot be handed to anyone.
3. **The alert wording table is empty in this workspace.** Even where alerts do
   fire, they would show the internal event name and email would stay off until
   the wording rows are set up.
4. **No "who can delegate" control.** The permission grid controls viewing,
   creating and editing per module, but there is no separate switch for
   assigning work to someone else. Today anyone who can edit a project can
   assign.
5. **No tracking screen for the assignor.** You see tasks inside one project,
   but not one list of everything you handed out across projects with overdue
   flags.

## Recommended approach: one delegation record for everything

Rather than adding a "person responsible" field to a dozen different tables,
add one **assignment** record that can point at anything: a project, a plan, a
phase, a production job, a lab lot, a vendor order, an aligner treatment, a case
request, or a plain task. Each record holds who assigned it, who it went to,
what it is about, a note, a due date, and a status (open, accepted, done,
declined, reassigned).

Why this shape:

- One place to look for "what I gave out" and "what I owe", regardless of module.
- Adding delegation to a new module later means one line, not a migration.
- History is kept — reassignments append rather than overwrite, so you can see
  a step was passed from one person to another.

## Options for who may delegate

- **A. Role-based (recommended).** Add two switches to the permission grid:
  "Assign work to others" and "Assign work outside my organisation". Organisation
  owners and coordinators get the first by default; only owners and platform
  admins get the second.
- **B. Anyone who can edit.** Simplest, no new controls, but a junior user can
  push work onto a senior one.
- **C. Owner-only.** Safest, but coordinators lose the day-to-day job they exist
  for.

## External team members

An external person (a lab technician, a visiting doctor, a vendor) can be an
assignee only if they can actually see the thing you delegate. Two variants:

- **They have a login.** Assignment automatically grants access to that one
  project for as long as the assignment is open — narrow and revocable.
- **They have no login, only an email.** They get an email with a secure link to
  a single-item page where they can mark it done or add a remark. No login, no
  access to anything else.

Risk to watch: assignment must never widen access silently. Every access an
assignment grants will be visible on the access review screen and removed when
the assignment closes.

## Notifications

On assign, reassign, due-soon, overdue and completion:

- an in-app alert to the assignee, plus one back to the assignor on completion
  or decline;
- an email when the person's alert settings allow it;
- one alert per event, never duplicated into Messages, matching the existing
  rule that Messages, Notifications and Inbox never show the same thing twice.

The wording rows for these events need seeding, since that table is empty here.

## Impact on other parts of the app

- **Inbox** gains delegated items of every kind, not just tasks and journey steps.
- **Project page** gains a "Delegated" section listing everything handed out on
  that project with its status.
- **A new "My delegations" view** shows both directions: assigned to me, and
  assigned by me, with overdue first.
- **Production and lab screens** keep their existing designer/technician fields;
  the new record sits alongside them and does not change how jobs are billed or
  how stock moves.
- **Reports and export** include delegations, so the workbook round trip stays
  complete.
- **Nothing financial changes.** Invoices, receipts and stock are untouched.

## Risks and how they are handled

- *Notification noise* — batched due reminders, and each person can mute
  categories.
- *Work assigned to someone who cannot see it* — blocked at the point of
  assigning, with a plain message explaining why.
- *Orphaned work when a person leaves* — archiving a person lists their open
  delegations and forces a reassign or close.
- *Two sources of truth for production ownership* — the production fields stay
  authoritative for the job; the delegation record references them rather than
  copying them.

## Suggested order of work

1. Delegation record plus the permission switches, applied to tasks and journey
   steps only. Verify end to end.
2. Notifications and emails on assign, reassign, overdue, complete, decline.
3. "My delegations" view and the project page section.
4. Extend to plans, phases, production jobs, lab lots, vendor orders, case
   requests, aligner treatments.
5. External assignees: scoped access for logins, secure single-item link for
   email-only people.
6. Export, reports and the walkthrough guide updated.

## Technical notes

- New `assignments` table: `id`, `assigner_user_id`, `assignee_user_id`
  (nullable), `assignee_entity_id` (nullable), `assignee_email` (nullable),
  `subject_type`, `subject_id`, `patient_id` (project key, for access checks),
  `note`, `due_at`, `status`, `accepted_at`, `completed_at`, `superseded_by`,
  timestamps. Grants for `authenticated` and `service_role`; RLS via
  `can_access_patient` plus assigner/assignee visibility.
- Reachability check reuses `can_access_patient`; assignment-granted access is an
  additive branch, mirrored in `access_snapshot` and the parity probe, with a
  before/after parity snapshot on the turn that adds it.
- Notifications go through the existing `notify()` engine with new event types
  and seeded `notification_templates` rows, so per-user settings and email
  toggles keep working. `get_my_inbox` gains an `assignment` branch.
- Two new permission rows (`delegation.assign`, `delegation.assign_external`)
  seeded into `permissions`/`role_permissions` for owner and coordinator, with
  the grid remaining the single source of truth.
- Email-only assignees reuse the existing reply-token pattern rather than a new
  auth path.
