# Workspace Setup: audit, then make it the only place you need

## What I checked
Read `src/pages/WorkspaceSetup.tsx`, `Organisations.tsx`, `OrganisationDetail.tsx`, `Settings.tsx`, `AdminRolePermissions.tsx`, `AdminIdentity.tsx`, `TeamManagement.tsx`, `CirclesTab.tsx`, `Sidebar.tsx`, and searched the whole app for `org_modules` writes.

Headline correction to your theory: the consolidation did **not** strip the editors. The tabs mount the real pages with their real dialogs, so People, Access & Roles, Records and Identity Links are fully editable inside `/workspace-setup` today. What *is* read-only is the **organisation layer itself** — the org list, the org detail page (explicitly marked "READ-ONLY" in its own header) and Modules, which has **no write path anywhere in the codebase** for anyone, admin included.

## Audit table — /workspace-setup tabs

| Tab | What a platform admin can edit today | Read-only part | Deliberate or artefact | Where the working editor lives | Reachable from nav? |
|---|---|---|---|---|---|
| Organisations | Create org (`NewOrganisationDialog` → `create_organisation`) | Rename, slug, kind, default-tenant, archive; module counts | Deliberate stub ("Provisioning, toggling and membership editing arrive in later steps") | Nowhere — no editor exists | n/a |
| People | Everything: create user, edit profile, reset password, change global role, granular permissions, asset policy, add/remove assignments, set primary | nothing | — | This tab is `TeamManagement` itself | Yes: sidebar Workspace Setup; also `/team`, MoreDrawer, Command Palette |
| Circles | Create/delete circles, add/remove members and resources (admin full, manager members-only) | nothing | — | in-tab | Yes |
| Access & Roles | Toggle every permission per role, clone a role's grants, create custom roles, save | admin role row locked | Deliberate (admin short-circuits all checks) | in-tab (`AdminRolePermissions`) | Yes; `/admin/roles` still resolves |
| Records | Full CRUD on doctors/clinics/labs/companies, plus jump-off buttons to exports, archives, presets, notifications, tools, automation, health | nothing | — | in-tab (`Settings`) | Yes; `/settings` still in MoreDrawer + Command Palette |
| Identity Links | Link a review-queue row to a record, ignore a row | Bulk backfill controls | Deliberate | in-tab (`AdminIdentity`) | Yes; `/admin/identity` resolves |

## Audit table — organisation detail (`/organisations/:id`)

| Tab | Admin can edit | Read-only | Deliberate or artefact | Real editor | Reachable? |
|---|---|---|---|---|---|
| Profile | nothing | name, slug, kind, default flag, counts | Artefact — page shipped as a read-only viewer with a permanent "Read-only" badge | none exists | n/a |
| People | Provision a new member (`ProvisionMemberDialog`), remove non-owner memberships | change someone's org role, promote to owner, set primary | Artefact | Global role/permissions only, in Workspace Setup → People | Yes |
| Access | nothing — assignment table is a report | add/remove/expire assignments, fix "name only" grants | Artefact | Workspace Setup → People (per-person assignment chips) | Yes, but you must leave the org context and find the person |
| Finance | nothing (credit ledger panel is a ledger) | rate cards, settlement terms, claim types | Half deliberate — these are Finance-module records | `/finance/rate-cards` (live module page, not a legacy admin route) | Yes, sidebar Finance |
| Modules | **nothing** | every module toggle | Deliberate stub, and the reason your Modules tab feels dead: no `org_modules` write exists in the app at all | none | n/a |
| Activity | Finish or cancel a stalled invite | event feed | Deliberate | in-tab | Yes |

Net: 4 of 6 Workspace Setup tabs are already full editors. The gap is the organisation object — profile, org roles, assignments-in-context, and modules.

## The fix

**1. Modules become editable by you, visible to them.** Add an admin-only toggle per module on the org Modules tab, writing `org_modules` through a new `set_org_module` server function (admin-checked in the database, audit-logged, with a confirmation for disabling a module that has live records). Org owners keep exactly today's read-only list plus a "Request a change" action that notifies platform admins — your rule, preserved.

**2. Org Profile becomes editable.** Inline edit for name, slug, kind and default-tenant, admin only. The blanket "Read-only" badge is replaced by a role-aware badge: "Platform admin — full control" vs "Owner — read-only".

**3. Access edited in context.** Move the per-person assignment editor onto the org Access tab: add an assignment, change its target, set expiry, delete it — with the "Projects granted" number recomputing after each save so a zero is visible immediately. Same component reused, so Workspace Setup → People keeps working unchanged.

**4. Org roles editable on the org People tab.** Change org role, set primary, promote to owner — admin only, with the existing guard that owners are only removed by a platform admin.

**5. "View as" on every person row.** Wire the existing impersonation session straight into the People tables in both surfaces, so "why can't Priya see the case?" is one click from the row that already shows her zero.

**6. One flow, made literal.** The numbered stepper becomes: 1 Organisation → 2 Owner → 3 People → 4 Access → 5 Modules, each step marked done/not-done from real data (org exists, owner membership exists, ≥1 member, ≥1 assignment resolving to >0 projects, modules explicitly configured). Creating an org drops you at step 2 in that org's detail rather than back on the list.

**7. The empty state does real work.** A signed-in user whose access resolves to zero projects gets a plain panel — "You're not linked to a clinic or lab yet — ask your administrator" — with their name and the admin contact, instead of an empty dashboard. Same check the Data Quality "zero project access" audit uses.

**8. Navigation honesty.** `/settings`, `/team`, `/admin/roles`, `/admin/identity` stay as aliases (bookmarks and audit links point at them), but each one gains a banner linking to its Workspace Setup home so there is one obvious place. Duplicate MoreDrawer and Command Palette entries are relabelled to point at the Workspace Setup tab.

## Technical notes
- New DB function `public.set_org_module(_org_id uuid, _module text, _enabled boolean)`, `security definer`, admin-only, writes `org_modules` + `audit_logs`; `org_modules` write policy stays admin-only so an owner cannot self-enable.
- New `public.update_organisation(...)` for profile edits, admin-only, audit-logged; slug uniqueness enforced.
- Assignment editing reuses the existing `user_assignments` mutations from `TeamManagement`, extracted into a shared `AssignmentEditor` component so both surfaces share one code path.
- Zero-access panel reuses the existing project-visibility count RPC; no new access logic.
- Verification: parity snapshot before/after (zero granted→not-granted moves), a live module toggle proven to deny by direct URL, an owner-role refusal on `set_org_module`, and one assignment edit shown moving a person from 0 to non-zero projects visible.
