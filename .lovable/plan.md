# Delegation — verified findings, then a deliberately small build

All three of your constraints accepted. Two of them changed what I found.

## A. The picker check you asked for — done, and it fails

I read the live database rules for tasks. Result:

**The screen filters the assignee list. The database does not check it at all.**

The rule for creating a task says only "the creator must be you, or you are a
platform admin". It does **not** require that the person you hand it to can see
the project, and it does not even require that *you* can see the project. So
today, any signed-in person can create a task on any project and hand it to
anyone, by any means other than the screen.

Same shape as the zero-access rule living in one doorway of eighteen — you were
right to insist on proving it.

Journey steps are better: their rules do check project access on the way in.
Tasks are the outlier.

So step 0 is now: **fix the task rule** so creating or reassigning a task
requires that both you and the assignee can see the project. This is a
correction to something already live, independent of delegation, and it will be
its own change with a before/after parity snapshot.

One related detail: the read rule lets an assignee read a task row even with no
project access. That leaks a task title, not the project. Once the write rule is
fixed, no such row can be created, but I will note it rather than quietly widen
or narrow reading.

## B. No new views — confirmed possible

The personal work list already has a row of filter chips (All, Journey, Task,
Agent, Invoice, Aligner, Appt change, Booking) driven by the item's source. So:

- items handed **to me** arrive as one more source in that same list — no new
  screen;
- **"Handed out by me"** becomes one more chip on that same row, not a page.

No new destination is added anywhere. Nothing to say "why not" about.

## C. Dead-end links — first, and separately

Confirmed from the live function: agent alerts always link to `/inbox`, and the
aligner-overdue rows link to the project but not the specific aligner. Fixing
this needs no new table and touches nothing else, so it goes first as its own
change: each alert links to the record it is about, using the existing single
link-builder so a bad path cannot ship again.

## D. What exists today (corrected)

| Thing | Person field | Way to set it | Anyone told? |
|---|---|---|---|
| Task on a project | yes | yes — picker on the project page; self-assigned follow-up at visit close-out | no |
| Journey step | yes | **no** — seed data only | no |
| Production job (designer, technician) | yes | **no** — carried through a save, never shown | no |
| Aligner treatment (designer) | yes | **no** — nothing reads or writes it | no |
| Expense (person) | yes | records who spent, not a hand-over | no |
| Procedure record (performed by) | yes | yes — billing attribution, not a hand-over | n/a |
| Team access grants | n/a | yes, on the team screen — this is *who may see what*, not a work queue | n/a |

Cannot be handed to anyone at all: plans, phases, plan sections, case requests,
estimates, invoices, consents, lab lots, vendor orders, quick captures.

Nothing notifies on assignment. The "also notify related parties (…assigned)"
toggle is not inert, but "assigned" there means *staff holding an access grant
for that clinic, doctor or lab* — nothing reads an assignee column. For
delegation it is the wrong list. The wording table is also empty here, so an
alert would show a raw event name and no email.

## E. Decline behaviour — confirmed as you expect

When someone declines:

1. the assignor gets a bell and an email naming who declined and why;
2. the item returns to unassigned immediately — it is never left owned by
   someone who refused it;
3. it appears in the assignor's "handed out by me" chip flagged **Needs
   attention**, and stays there until reassigned or closed;
4. the declined record is kept, so the chain (given → declined → given again) is
   visible rather than overwritten.

Nothing is silently dropped, and no item can sit unowned and invisible.

## F. Everything else, as you confirmed it

- Refusal, never a grant. If the person cannot already see the project the
  hand-over is refused with a plain reason and a link to the access screen.
- Enforced by a database trigger, so it cannot be side-stepped by a direct
  write, not only by the screen.
- The parity snapshot before and after must be byte-identical. That is the proof
  it grants nothing.
- Plans, phases and tasks only.
- People with logins only. Email-only external delegation is a separate piece of
  work, not a footnote.
- Production untouched. When production is added later the delegation record
  points at the existing designer/technician fields rather than copying them.
- One new grid switch, "Hand work to others", on for owner, coordinator and
  doctor.

## G. Order of work

0. **Fix the task write rule** (both sides must see the project). Own change,
   parity snapshot, proven by attempting a refused write as a low-access role.
1. **Fix the dead-end alert links.** Own change, no new table.
2. Delegation record + refusal trigger + grid switch — plans, phases, tasks.
   Verified by walking two roles including a refused hand-over.
3. Notification wording rows, bell and email, correct deep links, decline loop.
4. The two new chips on the existing work list. No new screens.
5. Only then: production, lab lots, vendor orders, aligner steps.
6. Only then: email-only external assignees, as its own piece.

## H. Remaining risks

- **Refusals will feel obstructive at first**, because three of your real
  projects are reachable by almost nobody. The refusal message names that and
  links to the access screen.
- **Step 0 may break an existing habit.** If anyone has been creating tasks on
  projects they cannot see, that stops working. I expect nobody has, but I will
  count existing task rows that would fail the new rule and report before
  applying it.
- **Notification noise** — one alert per hand-over, batched due reminders, never
  mirrored into Messages.
- **People leaving** — archiving a person must list their open hand-overs and
  force a reassign or close.
- **Rendering** — the work-list chips, the project task section and the alert
  cards are present in code; I will confirm each one on screen as a signed-in
  user in the same step that touches it, rather than claiming it now.

## Technical notes

- Step 0: replace `tasks` INSERT/UPDATE policies so the check requires
  `can_access_patient(auth.uid(), patient_id)` and, when `assigned_to` is not
  null, `can_access_patient(assigned_to, patient_id)`. Count violating existing
  rows first. Snapshot `access_parity_take` before and after.
- Step 1: `get_my_inbox` `agent_alert` branch links via the existing
  `notification-links` vocabulary using the alert's subject; add a subject
  reference to `agent_alerts` only if one is missing, otherwise derive it.
  `lint-notification-links.mjs` must stay green.
- Step 2: `public.assignments` — `id`, `assigner_user_id`, `assignee_user_id`,
  `subject_type` (`task` | `treatment_plan` | `phase`), `subject_id`,
  `patient_id`, `note`, `due_at`, `status`
  (`open|accepted|done|declined|superseded`), `accepted_at`, `completed_at`,
  `decline_reason`, `superseded_by`, timestamps. GRANT to `authenticated` and
  `service_role`; RLS readable by assigner, assignee, or `can_access_patient`.
  `BEFORE INSERT OR UPDATE` trigger asserts `can_access_patient(assignee, patient_id)`.
  No branch added to `can_access_patient`, `access_snapshot` or
  `user_visible_project_count`.
- Step 3: new event types `assignment_created`, `assignment_completed`,
  `assignment_declined`, `assignment_overdue` through the existing `notify()`
  path with seeded `notification_templates` rows; related-party fan-out off —
  the recipient is explicit. Decline sets `assignee_user_id` to null, `status`
  to `declined`, and notifies the assigner.
- Step 4: `get_my_inbox` gains an `assignment` source plus a `handed_out` source
  for open items I assigned; `NextActionsView` `SOURCE_META` gains two entries.
  No route added.
- Export workbook gains an `Assignments` sheet at step 4.

## Note

`roadmap.md` needs the step-0 task rule fix and the alert-link fix added as
their own entries. I have not edited it because planning does not touch project
files; it is the first thing I will do on approval.
