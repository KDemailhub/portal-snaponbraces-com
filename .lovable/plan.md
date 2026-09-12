# Workspace Setup, made easy — organisation-centred

Nothing about how the application works changes. No new tables, no new access
rules, no new routes. This is about where things sit and what the screen tells
you next, using the parts already built.

## Why it still feels hard

- Six whole screens are stacked inside tabs, so each tab repeats a title and
  breadcrumbs and feels like a different page.
- The step row says what is missing but doesn't take you there.
- The same name can exist as an organisation and as a record, and you only find
  out later.
- Whether a person can actually see anything is buried a tab away.

The organisation page (`/organisations/$id`) already does the real work well —
Profile, People, Access, Records, Finance, Modules, Activity, including the
honest "projects visible" number. So it becomes the one place work happens, and
Workspace Setup becomes the front door that picks an organisation and says what's
next.

## The shape

**Front door — `/workspace-setup`**

1. "What are you setting up?" stays at the top (organisation / record / person).
   This is what stops the same name existing twice.
2. One card per organisation you may administer. Each card shows its own state:
   owner named, people added, at least one person can see projects, modules
   chosen — plus people and records counts. Every unfinished item is a button
   straight into that organisation's matching tab.
3. A collapsed "Advanced" row for the platform-wide screens that are not
   per-organisation: Access & Roles, Records catalogue, Identity Links, Circles.
   Same routes, just no longer competing for attention.

**Inside an organisation** — unchanged tabs, plus a one-line "next step" strip at
the top of the page that mirrors the card, so you never lose the thread after
jumping in.

**One heading per screen** — a page rendered inside another page hides its own
header and breadcrumbs. Visiting `/settings`, `/team`, `/organisations` directly
looks exactly as it does today.

**Names** — the look-alike warning already exists as a component; it also appears
on the organisation card and inside the create dialogs, so a near-duplicate is
caught while you type, not discovered a week later.

**Access** — each card reads "N of M people can see projects" from the single
shared definition (`user_visible_project_count`), with a "Fix access" button. The
zero-access people list sits beside it instead of on its own tab.

## Options for you to choose

**A. Front door only** (smallest)
You get the organisation cards and the Advanced row. Tabs inside the
organisation page stay as they are.
*What you'd notice:* far less repetition, and every "missing" item becomes a
button. Nothing you know how to do moves.

**B. Front door + next-step strip inside each organisation** (recommended)
As A, plus the one-line "do this next" strip on the organisation page itself.
*What you'd notice:* you can finish a whole organisation without going back and
forth. Slightly more on the organisation page.

**C. B + a short guided run for a brand-new organisation**
As B, plus: creating an organisation walks you name → owner → first person →
access → modules in sequence, then drops you on the finished organisation page.
*What you'd notice:* setting up a new partner clinic becomes one path with no
decisions about where to click. Existing organisations are untouched, and you can
leave the run at any point — it saves as it goes, it is not a wizard that holds
your work hostage.

All three keep every current route working. C is the only one that adds a new
screen; A and B add no new pages at all.

## Wiring rules (no gaps, no duplicates)

- No schema change, no new write paths, no new access logic. Counts come from the
  existing `user_visible_project_count` RPC and existing tables.
- Deep links keep working: `/workspace-setup`, `/organisations`,
  `/organisations/$id?tab=…`, `/settings`, `/team`, `/admin/roles`,
  `/admin/identity`, `?tab=` params included.
- Nothing becomes orphaned: every tab that leaves the front door is reachable via
  the organisation page or the Advanced row.
- One implementation per idea: the setup-order component gains an `orgId` mode
  instead of a second copy; the collision check stays in `src/lib/name-collision`
  behind the existing `NameCollisionNotice`; the "embedded" flag is one shared
  flag, not a prop invented per page.
- Role gating unchanged — platform admin sees every organisation, an owner/admin
  only theirs, Circles visibility unchanged, and the database enforces it anyway.

## Technical notes

- `src/pages/WorkspaceSetup.tsx` — replace the `Tabs` stack with the launcher;
  keep `useRole`/`useOrgRole` gating and the `?tab=` param for Advanced.
- New `src/components/workspace/OrgSetupCard.tsx` — per-organisation state and
  jump links into `/organisations/$id?tab=…`.
- `SetupStepper.tsx` — optional `orgId` prop, reusing its existing predicates;
  aggregate mode retired once unused.
- Embedded-mode context consumed by `Organisations`, `TeamManagement`,
  `Settings`, `AdminRolePermissions`, `AdminIdentity` to skip `PageHeader`.
- Option C only: a `?new=<orgId>&step=…` run on the organisation page — a mode of
  the existing page, not a parallel screen.

## Verification

- Walk `/workspace-setup` as platform admin and as an organisation owner; only
  permitted organisations and tabs appear.
- Every readiness button lands on the right organisation and tab.
- Access-parity snapshot before and after — counts must be identical, since this
  turn changes presentation only.
- Typecheck, build, existing tests, repo guard scripts.
