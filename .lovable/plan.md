# Delegation — investigation report, then a small proposal

My earlier draft was too generous. The trace through the code shows less
working than I claimed. Corrections are marked below.

## 1. What exists today (verified in code and in the live database)

| Thing | Person field | Way to set it in the app | Anyone told? |
|---|---|---|---|
| Task on a project | yes | yes — "Assign to" picker on the project page, and self-assigned follow-ups at visit close-out | **no** |
| Journey step | yes | **no** — only the test-data seeder ever fills it | no |
| Production job (designer, technician) | yes | **no** — the form carries the values through a save but never shows a control | no |
| Aligner treatment (designer) | yes | **no** — nothing in the app reads or writes it | no |
| Expense (person) | yes | not a work hand-over; it records who spent | no |
| Procedure record (performed by) | yes | yes — but it is attribution for billing, not a hand-over |  n/a |
| Team access grants | n/a | yes, on the team screen | n/a |

Two of my earlier claims were wrong: journey-step assignment and production
designer/technician are **not** usable features — the columns exist and nothing
in the app sets them. Only task assignment is real.

The team access grants are a different idea entirely: they say *which clinics,
doctors, labs and projects a person may see*. They are not a work queue, and
they must not be confused with delegation.

## 2. What cannot be delegated at all

No person field exists on: plans, phases, plan sections, case requests,
estimates, invoices, consents, lab lots, vendor orders, quick captures. So
none of these can be handed to anyone today.

## 3. Does anything notify on assignment? No.

Creating or reassigning a task writes the row and stops — no bell, no email.
Notifications are fired only by domain events (bookings, case-request changes,
lot updates, user management).

The "also notify related parties (patient, providers, assigned)" toggle is
**not inert, but "assigned" does not mean the assignee**. It resolves to staff
who hold an *access grant* for that clinic, doctor or lab. Nothing reads a task's
or a job's assignee column. So for delegation purposes it is the wrong list.

The wording table for notifications is also empty in this workspace, so even a
correctly fired alert would show a raw event name and no email.

## 4. Is there an "assigned to me" or "I delegated this" view?

Half of one. The personal work list does gather journey steps and tasks
assigned to me, plus alerts, overdue aligner changes and booking requests — I
confirmed this in the live function. So "assigned to me" works for tasks.

There is no "I delegated this" view anywhere. And you are right about the
alerts: they link to `/inbox` instead of to the thing itself, so an alert is a
dead end.

There is also no "assign" permission anywhere in the grid. Today anyone who can
edit a project can assign a task to anyone.

## 5. What I now propose — deliberately small

### The smallest useful version

**One delegation record, wired to plans and phases plus the existing tasks,
with a notification and both-side views. Nothing else.**

That is: a single `assignments` record that points at a subject (a task, a plan,
a phase) and holds who gave it, who has it, a note, a due date and a status.
Plus:

- a bell and an email to the assignee on hand-over,
- the item appearing in their personal work list, linked **to the item**, not to
  the inbox,
- a "Delegated by me" view for the assignor, overdue first.

Everything else — production jobs, lab lots, vendor orders, case requests,
aligner steps, external people — waits. I would rather plan and phase
delegation be trustworthy than have eight half-features.

### Assignment does not grant access — full stop

If the person cannot already see that project, the hand-over is **refused**
with a plain reason ("Priya cannot see this project. Give her access first, or
pick someone else."). It is checked in the database, not only in the screen, so
it cannot be bypassed. No new access path is created, and the single definition
of who can see a project stays the only one.

This is a change from my earlier draft, which proposed granting scoped access
automatically. That was wrong for exactly the reason you gave.

### Who may assign

A new switch in the permission grid: **"Hand work to others"**. Turned on for
organisation owner, coordinator and doctor to start; off for everyone else.
The grid stays the only thing that decides. Because access is never granted by
assigning, a bad assignment is an annoyance, not a security hole.

### External people — not in the first version

An external party can only be handed something if they can already see the
project, which for a lab or referring doctor means they already have a login
and a grant. So: **people with logins only**, in the first version. Email-only
delegation would need a per-item secure link with its own expiry and audit, and
that is a separate piece of work, not a footnote.

### What each side sees

- **Assignee:** the item in their personal work list with its due date, a link
  straight to the plan or phase, and Accept / Done / Decline with a reason.
- **Assignor:** a "Delegated by me" list across all projects showing status and
  overdue flags, plus a "Delegated" section on the project itself.
- Both see the history: reassignments append, so a hand-over chain is visible.

## 6. Risks and honest concerns

- **The two-writers trap.** The dead designer/technician columns are exactly the
  problem you named. The new record must not become a second answer to "who owns
  this job". So in this version it does **not** touch production at all, and when
  production is added later, the production fields stay authoritative and the
  delegation record points at them rather than copying them.
- **Refusals will feel obstructive** the first few times, because three of your
  real projects are currently reachable by almost nobody. The refusal message
  will name that and link to the access screen.
- **Notification noise** — one alert per hand-over, batched due reminders, and
  never mirrored into Messages.
- **People leaving** — archiving a person must list their open hand-overs and
  force a reassign or close, otherwise work silently disappears.
- **What I still cannot promise** — whether the task-assignee picker is
  restricted server-side today. The screen says it shows only people with access,
  but I have not proven the database enforces it. Step one of the build verifies
  this before anything is added.

## 7. Order of work

1. Delegation record, refusal rule, permission switch — plans, phases, tasks.
   Verify by walking two roles, including a refused hand-over.
2. Notification wording rows, bell and email, correct deep links.
3. "Delegated by me" view and the project section.
4. Only then consider production, lab lots, vendor orders, aligner steps.
5. Only then consider email-only external assignees, as its own piece.

## Technical notes

- `public.assignments`: `id`, `assigner_user_id`, `assignee_user_id`,
  `subject_type` (`task` | `treatment_plan` | `phase`), `subject_id`,
  `patient_id`, `note`, `due_at`, `status`
  (`open|accepted|done|declined|superseded`), `accepted_at`, `completed_at`,
  `decline_reason`, `superseded_by`, timestamps. GRANT to `authenticated` and
  `service_role`; RLS: readable by assigner, assignee, or anyone passing
  `can_access_patient`.
- Reachability is enforced by a `BEFORE INSERT/UPDATE` trigger asserting
  `can_access_patient(assignee_user_id, patient_id)`, so RLS cannot be
  side-stepped by a direct write. No branch is added to `can_access_patient`,
  `access_snapshot` or `user_visible_project_count` — a parity snapshot before
  and after should be byte-identical, which is the proof this grants nothing.
- `get_my_inbox` gains an `assignment` branch with `link` pointing at the
  subject (`/patient/<id>?plan=<id>` etc.), not `/inbox`. The existing
  `agent_alert` branch's `/inbox` links get fixed in the same step.
- One permission row `delegation.assign` seeded into
  `permissions`/`role_permissions` for admin, owner, coordinator, doctor;
  `usePermissions`/`Can` used at the control, `has_permission` at the write.
- Notifications via the existing `notify()` path with new event types
  (`assignment_created`, `assignment_completed`, `assignment_declined`,
  `assignment_overdue`) and seeded `notification_templates` rows so per-user
  email toggles keep working. Related-party fan-out stays off for these events —
  the recipient is explicit.
- Before step 1: confirm live RLS on `tasks`/`journey_steps` for whether
  `assigned_to` is server-side restricted, and record the answer.
- Export/import workbook gains an `Assignments` sheet in step 3.
