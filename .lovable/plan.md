# Coherence Pass — Workspace Setup, Org-Owner Delegation, Interaction Rules, Progressive Help

Design only. No code until approved.

## 0. org_claim_types-style note on scope
Nothing here changes data, money, or event flow. Every change is navigation, gating, and presentation. No migration touches billing, contribution, or email tables.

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
| 1 | Org-owner gate: `requireOrgRole`, scoped list, per-tab tiering, RLS check | M | role-gate loosening (intentional) |
| 2 | `/workspace-setup` shell + 5 tabs wrapping existing pages, 5 redirects | M | none — all old routes preserved |
| 3 | Sidebar Workspace group collapse; Permissions Matrix off nav | S | bookmark-safe |
| 4 | Button states (`notPermitted`) + raw-Button sweep | S | none |
| 5 | Chip audit: interactive vs informational, remove hover-open | M | none |
| 6 | Slide-over rule: route local sheets through `RelationalPreviewDrawer` | L | touches 6 list screens |
| 7 | `FloatingLayer` host consolidation | M | mobile layout regression risk |
| 8 | Hint store + first 20 hints | M | one new table |

Bookmarks: none break — the six routes stay live (five redirect to their tab, `/admin/permissions-matrix` renders the compare view). `/admin/assignments → /organisations` redirect keeps working.
