# Coherence Pass — Workspace Setup, Org-Owner Delegation, Interaction Rules, Progressive Help

Design only. No code until approved.

## 0. org_claim_types-style note on scope
Nothing here changes data, money, or event flow. Every change is navigation, gating, and presentation. No migration touches billing, contribution, or email tables.

---

## Step 0 (NEW, runs first) — RLS read check, findings from live SQL

Checked before touching any gate. **Verdict: route access alone would give an org owner three empty tabs.** Two distinct resolver families exist and they do not agree.

| Table | SELECT policy | Org owner reads own rows today? |
|---|---|---|
| `entity_users` | `entity_users_read_authenticated` → `true` | **Yes** (any authenticated user reads all rows — separately worth narrowing) |
| `member_invites` | `org_id = ANY(user_org_ids(auth.uid()))` + admin policy | **Yes** — `user_org_ids` counts direct org membership |
| `party_finance_terms` | `ledger_can_see(org_id, party_entity_id)` | **No** |
| `fee_schedules` | `ledger_can_see(org_id, party_entity_id)` | **No** |
| `contribution_claims` | `ledger_can_see(org_id, party_entity_id)` | **No** |
| `credit_lots` | `ledger_can_see(org_id, party_entity_id)` | **No** |

Root cause: `ledger_can_see` = `ledger_is_internal()` (global `admin` or `accounts` only) **OR** `my_org_ids()` **OR** `my_entity_ids()`. `my_org_ids()` resolves orgs *only* through `settings_entities` rows — it never looks at `entity_users.org_id`. An owner appointed by `create_organisation` holds a **direct org membership** (`org_id` set, `entity_id` null), so `my_org_ids()` returns nothing for them. `ledger_can_manage` has the same hole plus an `is_primary` requirement that direct org owners cannot satisfy at all.

So `user_org_ids(_user)` (used by modules, invites, `org_role_of`) is org-aware, while `my_org_ids()`/`is_org_primary` (used by all finance RLS) is not. Write policies on the finance tables are also `admin`/`is_org_primary` only.

### Consequence for the build order
Step 0 becomes **its own change with its own verification**, before any gate loosening:
1. Align the finance resolvers on the org-aware path: `my_org_ids()` returns `user_org_ids(auth.uid())`, and `ledger_can_manage(_org)` accepts `org_role_of(auth.uid(), _org) in ('owner','admin')` alongside the existing admin/`is_primary` paths. No policy text changes — the four finance policies inherit the fix.
2. Separately narrow `entity_users_read_authenticated` from `true` to own-org + admin. This is a **tightening** and is the one part of Step 0 that can remove access, so it gets its own before/after diff and a check that Team, People and modules still resolve.
3. Verification: pre/post parity snapshots (`pre_step0` / `post_step0`), plus a per-table row-count read as the org owner, proving each of the six tables returns rows for their own org and zero for another org.

Report first, change second: the table above **is** the report. Nothing is applied yet.

---

## 1. Workspace Setup — one surface, four steps

### Proposed tree
```text
/workspace-setup                     nav label: "Workspace Setup"   (new canonical surface)
├── ?tab=organisations   Organisations   list + "New Organisation"      (from /organisations)
│     └── /organisations/$id            org detail, tabs kept as-is     (deep link, unchanged)
│           Profile · People · Access · Finance · Modules · Activity
├── ?tab=people          People          (from /team)  invite, roles, per-user overrides
├── ?tab=access          Access & Roles  (from /admin/roles + Permissions Matrix as read-only pane)
├── ?tab=records         Records         (from /settings entities: clinics, doctors, labs, companies)
└── ?tab=identity        Identity Links  (from /admin/identity) badge = unresolved count
```

### Disposition of the six screens
| Screen | Route | Becomes |
|---|---|---|
| Settings (entities) | `/settings` | **Tab** `?tab=records`. Route kept, redirects to the tab. Non-entity Settings cards (feature flags, automation link) stay on `/settings` as a "Advanced settings" deep link from the tab header. |
| Identity Links | `/admin/identity` | **Tab** `?tab=identity`. Route kept as deep link. |
| Team | `/team` | **Tab** `?tab=people`. Route kept as deep link (heavily bookmarked). |
| Organisations | `/organisations` | **Tab** `?tab=organisations`; `/organisations/$id` stays a full screen (too dense for a tab). |
| Roles & Permissions | `/admin/roles` | **Tab** `?tab=access` — the editable grid. |
| Permissions Matrix | `/admin/permissions-matrix` | **Retire from nav.** Read-only view of the same data; becomes a "Compare all roles" toggle inside the Access tab. Route kept, renders the toggle state. |

Sidebar result: Admin → Workspace group drops from 6 items to 2 (**Workspace Setup**, **Signup Requests**) plus **Inbox — All Users**. No route is deleted; every one of the six keeps working, five as redirect-to-tab, `/organisations/$id` unchanged.

Flow copy on the surface: a 4-step strip *Organisation → Owner → People → Access* that links between tabs, so the task order is visible rather than implied.

---

## 2. Org-owner gate (highest value item)

### Current
`/organisations` and `/organisations/$id` are wrapped in `ProtectedRoute requireAdmin`. Only global `admin` passes. `org_role_of` and `entity_users` already model owner/admin/member/viewer, and `provision_invite`/`provision_commit` already accept an org role — the data model supports delegation; only the route gate does not.

### Proposed
1. Add `requireOrgRole={['owner','admin']}` to `ProtectedRoute` (new prop) — passes if global admin **or** the caller holds that org role anywhere. `/organisations` list becomes reachable on a normal global role.
2. `/organisations` for a non-platform-admin lists only orgs from `user_org_ids(auth.uid())`; a single-org owner is redirected straight to their own `/organisations/$id`.
3. `/organisations/$id` gate becomes: global admin **or** `org_role_of(auth.uid(), $id) in ('owner','admin')`. Anything else → existing `NoAccessScreen`.
4. Tab visibility per tier:

| Tab | Platform admin | Org owner / org admin | Org member/viewer |
|---|---|---|---|
| Profile | edit | read | — |
| People | invite any role | invite **member/viewer** only; elevated roles open a "request approval" path | — |
| Access | edit | read own org, flag dead assignments | — |
| Finance | all orgs | own org only | — |
| Modules | edit | **read-only** (platform-only action) | — |
| Activity | all | own org, incl. stale invites | — |
5. Platform-only actions stay platform-only: creating an organisation, enabling/disabling modules, granting global roles above member/viewer, and anything on `/admin/*`.
6. RLS check before build: confirm `entity_users`, `member_invites`, `party_finance_terms` policies allow an org owner to read their own org's rows. If they are admin-only today, add owner-scoped `SELECT` policies via `org_role_of` — no widening beyond own-org.

Role-gate change flagged: this **loosens** two routes from platform-admin to org-owner. Nothing else loosens.

---

## 2b. Removal and revocation authority (the question that was missing)

Options considered:

| Option | Behaviour | Verdict |
|---|---|---|
| A. Owner cannot remove anyone | Every removal needs platform admin | Rejected — defeats delegation as badly as the read gate does |
| B. Owner removes any member of their org, including other owners/admins | Simple, but one owner can lock out another and there is no recovery path below platform admin | Rejected |
| C. **Owner removes `member`/`viewer` only; `owner`/`admin` removal needs platform admin; the login itself is never deleted** | Membership is revoked, the auth user and their history survive; audit row written | **Recommended — matches your instinct** |

Refinement on your wording: scope by **target role, not by who invited**. "Only what you invited" breaks the moment an owner changes, and the invited-by column is not reliably populated on the backfilled memberships. So: an org owner/admin may remove any `member` or `viewer` in their own org; `owner`/`admin` removals and self-demotion of the last owner are platform-admin actions and are blocked in the RPC, not just hidden in the UI.

Assignment revocation: an owner may revoke a `user_assignments` row scoped to an entity inside their own org. Two guards carry over from provisioning — revoking the person's **last** assignment would leave them with zero effective project access, so it is refused with the same message the Zero-Access Rule already uses, and the operator is offered "Remove from organisation" instead. Deleting the `auth.users` row stays platform-admin-only and is not exposed anywhere on this surface.

Soft-delete: membership removal sets `entity_users` inactive per the documented convention rather than hard-deleting, so the Activity tab can show and reverse it.

---

## 3. Four interaction rules

**a. Clickable vs not** — *If it navigates or previews, it gets `cursor-pointer` + hover ring + a `title`; if it is informational it gets neither, and stays a plain `Badge`.*
Implementation: `RelationalChip` (already resolves all 10 entity types through `relational-resolve.ts`) is the **only** interactive chip; everything else must be `<Badge>`. Audit targets: status badges in `BillingList`, `Production*`, `KanbanCard`, `SubmittedCases`, `Inventory` (informational — strip any hover styling), `OwnerChips`, `MiniHubPill`, `ConnectionPill` (navigable — must adopt the affordance), plus the `asStatic` variant of `RelationalChip` which currently keeps the interactive look.

**b. Slide-over vs navigate** — *Single click = slide-over preview; ⌘/Ctrl/Shift-click or an explicit "Open" button = full screen.*
Deviations to fix: `RelationalChip` hover-opens the drawer after 250ms (remove — hover must not open a pane); `PatientDetail`, `CRMHub`, `BillingList`, `SubmittedCases`, `GlobalKanban`, `ConsentForms` each open their own local Sheet/Drawer with different triggers — route them through `RelationalPreviewDrawer`; table rows in `BillingList`/`ProductionDashboard` navigate on single click (should preview); `EntityRail` and `SideRailDrawer` have no modifier support.

**c. Floating ribbon/panel** — *One dock, bottom-right, same enter/exit, Esc dismisses, dismissal remembered per user.*
Inconsistencies: `FloatingDock`, `PageQuickFab`, `ActionCenterPanel`, `MiniHubPill`, `RecentlyViewedStrip`, `ModuleAccentStrip` and `ImpersonationBanner` each own their position and dismissal; three of them are not Esc-dismissible; two overlap on mobile at 384px. Proposal: single `FloatingLayer` host that stacks registered panels in a fixed order.

**d. Button states** — *Working = spinner + busy label, still looks enabled-but-busy; not permitted = muted outline + lock icon + tooltip reason, never a spinner.*
`submit-button.tsx` collapses both into `disabled || busy`. Add a `reason`/`notPermitted` prop with a distinct look and rely on `Can`/`usePermissions` for the reason string. Coverage today is 24 files; the sweep must also cover raw `<Button onClick>` writes in `PresetForms`, `ConsentForms`, `AdminCatalogIO`, `TableSectionEditor`, `PatientNotesLedger`, `ShareSettingsDialog`.

---

## 4. Progressive help

Mechanism: `user_preferences` row per user holding `{ hints: { dismissed: string[], enabled: bool } }` (one JSONB column, RLS `user_id = auth.uid()`), read once into a `HintProvider`; component `<Hint id="billing.record-payment">one line</Hint>` renders an inline `?` that is **shown by default**, dismissible per id and globally from Profile. Falls back to localStorage before the row exists so first paint never waits.

First 20 hints: Record Payment (why it may be read-only) · Invoice lock · Credit note vs refund · Overpayment credit lot · Unbilled procedures register · Bill procedures (draft-only) · Plan → estimate (one draft per option) · Estimate send/lock · Rate card vs settlement term · Shadow-mode contribution posting · Frozen rate · Modules tab (read-only for owners) · Org role vs global role · Assignment resolves to zero projects · Invite requires an assignment · Identity link unresolved · Chip preview vs open · Kanban lane move rules · Share link expiry · Soft-delete/Archive vs delete.

---

## 5. Build order

| # | Step | Effort | Risk |
|---|---|---|---|
| 0 | **RLS read check + finance resolver alignment + narrow `entity_users` SELECT** (own change, own verification, `pre_step0`/`post_step0`) | M | tightening `entity_users` can remove access — diffed |
| 1 | Org-owner gate: `requireOrgRole`, scoped list, per-tab tiering, removal authority per 2b | M | **first deliberate loosening — parity snapshots `pre_gate`/`post_gate`, every changed cell named and justified; if `access_parity_take` is not callable from the SQL role, grant read-only EXECUTE first** |
| 2 | `/workspace-setup` shell + 5 tabs wrapping existing pages, 5 redirects | M | none — all old routes preserved |
| 3 | Sidebar Workspace group collapse; Permissions Matrix off nav | S | bookmark-safe |
| 4 | Button states (`notPermitted` vs busy) + raw-Button sweep | S | none |
| 5 | Chip audit: interactive vs informational, remove hover-open | M | none |
| 7 | `FloatingLayer` host consolidation | M | mobile layout regression risk |
| 8 | Hint store + first 20 hints | M | one new table |
| 6 | **Slide-over consolidation through `RelationalPreviewDrawer` — LAST** | L | largest, touches six daily-use list screens |

Bookmarks: none break — the six routes stay live (five redirect to their tab, `/admin/permissions-matrix` renders the compare view). `/admin/assignments → /organisations` redirect keeps working.

Out of scope in this workspace: all email work.
