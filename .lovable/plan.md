# Make Workspace Setup organisation-centred

Today Workspace Setup stacks six whole screens inside tabs, so you get repeated
titles, repeated breadcrumbs and six different mental models. The step row tells
you what is missing but doesn't take you there. Meanwhile the organisation page
already does the real work well (Profile, People, Access, Records, Finance,
Modules, Activity), including the honest "projects visible" number.

So: keep the organisation page as the one place work happens, and turn Workspace
Setup into the front door that picks an organisation and says what to do next.

## What changes

**1. Workspace Setup becomes a launcher, not a tab stack**

- Top: "What are you setting up?" stays (organisation / record / person) — it is
  the one thing that stops the same name existing twice.
- Middle: a card per organisation, each showing its own readiness — owner named,
  people added, someone can actually see projects, modules chosen — plus counts
  of people and records. Every unfinished item is a button that opens that
  organisation on the exact tab that fixes it.
- Bottom, collapsed under "Advanced": the platform-wide screens that are not
  per-organisation (Access & Roles, Records catalogue, Identity Links, Circles).
  They keep their own routes and stay linked, just not front and centre.
- The five-step row moves inside each organisation card, so "not done" always
  points at one named organisation instead of an aggregate.

**2. One heading per screen**

Pages embedded inside another page hide their own `PageHeader`/breadcrumbs, so a
tab never shows two titles. Standalone visits to `/settings`, `/team`,
`/organisations` are unchanged.

**3. Duplicate names surfaced where names get typed**

The look-alike panel is currently at the bottom of one tab. Its warning also
appears on the organisation card and in the create dialogs, so a near-duplicate
is caught at the moment of creation, not discovered later.

**4. Access made visible, not inferred**

Each organisation card shows "N of M people can see projects" from
`user_visible_project_count` — the same definition the audit and the zero-access
panel use. Zero is stated plainly with a "Fix access" button into the Access tab.
The zero-access people panel moves next to it instead of living on a separate tab.

## Wiring rules (so nothing is duplicated or orphaned)

- No new access logic, no new writes, no schema change. Every count comes from
  the existing `user_visible_project_count` RPC and existing tables.
- Existing routes all keep working: `/workspace-setup`, `/organisations`,
  `/organisations/$id`, `/settings`, `/team`, `/admin/roles`, `/admin/identity`.
  Deep links with `?tab=` continue to land correctly.
- Nothing is deleted: the tabbed content is reachable through the organisation
  page or the Advanced row, so no destination becomes orphaned.
- The setup-order component gains an `orgId` mode rather than a second copy; the
  aggregate version is retired once no caller uses it.
- Role gating unchanged: platform admin sees every organisation, an owner/admin
  sees only theirs, Circles tab visibility unchanged.

## Technical notes

- `src/pages/WorkspaceSetup.tsx`: replace the `Tabs` stack with the launcher
  layout; keep `useRole`/`useOrgRole` gating and the `?tab=` param for the
  Advanced row.
- New `src/components/workspace/OrgSetupCard.tsx`: per-organisation readiness +
  jump links (`/organisations/$id?tab=…`).
- `SetupStepper.tsx`: accept an optional `orgId` and render one organisation's
  five steps; reuse the same predicates it already has.
- Embedded-mode flag (context or prop) consumed by `Organisations`,
  `TeamManagement`, `Settings`, `AdminRolePermissions`, `AdminIdentity` to skip
  their own `PageHeader`.
- `LookAlikeNamesPanel` logic extracted so the card and the create dialogs share
  it via `NameCollisionNotice`.

## Verification

- Walk `/workspace-setup` as platform admin and as an organisation owner;
  confirm only permitted organisations and tabs appear.
- Confirm every readiness button lands on the right organisation tab.
- Access-parity snapshot before and after: counts must be identical, since this
  turn changes presentation only.
- Typecheck, build, existing tests, and the repo guard scripts.
