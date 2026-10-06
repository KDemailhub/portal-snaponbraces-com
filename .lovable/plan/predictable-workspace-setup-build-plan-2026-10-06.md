# Predictable workspace setup — build plan

Goal: setting up an organisation and its people follows one visible order, refuses broken states before saving, and never needs a test login to discover a mistake. The access rules themselves stay as they are (already measured correct); this changes the setup experience around them.

Delivered in five steps, one per turn, with a before/after access snapshot on every step that touches access.

## Step 1 — Multi-role editing (fixes the known trap)
- The person editor shows every role a person holds as a list of chips (e.g. Dr. Tom: Doctor + Clinic), not one dropdown.
- Add/remove a single role; the editor never overwrites the whole set.
- Internal-staff roles are greyed out for members of client organisations, with the reason shown (the database already refuses them).
- Verify by editing Joan and Dr. Tom, then signing in as each.

## Step 2 — Role templates per organisation type
Templates an admin picks instead of assembling roles by hand:

| Template | Roles given | Modules expected on |
|---|---|---|
| Client clinic — owner/admin | Clinic + org admin | per org |
| Client doctor | Doctor | per org |
| Client front desk | Clinic, view-only billing | per org |
| Internal staff (coordinator, designer, production, dispatch, accounts, sales) | that role | n/a |

- Client templates only appear for client organisations; internal templates only for the internal workspace.
- Freehand roles stay available under Advanced.

## Step 3 — Guided "Add person" stepper (in the People tab)
```text
[1 Organisation] [2 Record] [3 Person + template] [4 Access check] [5 Circle, optional]
```
- Search-first pickers; creating a new clinic/doctor record needs an explicit "Create" press and joins a "will be created" list. Nothing saves until Save.
- Step 4 shows the live "projects this person will see" count. A zero count explains why and offers: pick a record with projects, or save as clearly labelled "pending access".
- Save is one all-or-nothing action: a refusal leaves no half-made organisation or record.
- Organisation owners can use it within their own organisation only; elevated roles still wait for platform-admin approval.

## Step 4 — Organisation setup checklist
On each organisation card, a completeness strip:
- Owner present
- Service modules reviewed (planning / manufacturing / tracking / shop) — marked reviewed only when an admin confirms, not by default
- At least one record with a live assignment
- No people with zero access
Incomplete organisations are listed at the top of the Organisations tab.

## Step 5 — Module switch consequence preview
Before turning a module off (e.g. aligner tracking for Pan Dental), show who loses which pages and how many projects are affected, then confirm. The change is logged as an access change.

## Technical details
- Step 1: replace single-role writes in `manage-user.server.ts` and the team/person editors with add/remove role server functions; check via `has_permission`; rely on `guard_internal_role_for_clients` trigger and surface its message.
- Step 2: templates as a typed constant in `src/lib/role-templates.ts` mapping to `user_roles` + `entity_users.role`; no new permissions.
- Step 3: stepper inside the existing TeamManagement dialog; extend `provision_commit` to accept pending entity creations in one transaction; guard count from `provision_preview_access` on chosen existing records only (new records count 0).
- Step 4: one SQL function `org_setup_status(org_id)` returning the four checks; add `org_modules.reviewed_at/reviewed_by` (nullable, additive).
- Step 5: SQL preview function joining `route_module`, role grants and `user_visible_project_count`; reuse in `OrgModulesPanel`.
- Each step: lints (route-access, uncapped-queries) pass, build OK, Playwright walk as admin + one client user, snapshot before/after.
- Record the "roles edited additively; templates are the default path" rule in AGENTS.md.
