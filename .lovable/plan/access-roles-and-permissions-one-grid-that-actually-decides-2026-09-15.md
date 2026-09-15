# Access, roles and permissions — one grid that actually decides

## What is wrong today (verified, not assumed)

The app decides "may this person see this?" in **four** separate places that do not agree:

1. A fixed role list written into each page's file.
2. A separate menu list that decides what appears in the sidebar.
3. The editable permissions grid (Roles & Permissions).
4. Per-organisation module switches.

Your screenshot is exactly this: the clinic login is allowed the **Billing** group in the menu list, so the menu prints Invoices, Expenses and Receipts — but the Expenses page's own role list does not include clinic, so it answers "No access to this section". Menu sub-links are printed without asking whether the page will open.

Also confirmed against the live database:

- **File download, share links and tools access are not in the grid at all.** Downloads follow a separate file-policy table, share links are effectively admin-or-shop-manager, tools follow their own separate screen. So they cannot be granted or revoked per role today.
- **Saved custom roles do nothing.** A custom role is stored and given permissions, but people are still assigned the *base* role, and the app reads permissions for the base role. The saved set is never used.
- Several permission rows exist with no role attached at all (settings, presets, knowledge editing, audit export, critical transitions). Harmless for admins (who bypass everything) but they are dead switches in the grid.

## The decision you made

The grid decides everything. Menus and pages both read the same saved permissions, so what you save is what people get. To make that safe, the first step **copies today's access into the grid exactly**, so nobody loses anything on the day we switch.

## Delivery — one layer per turn, verified signed-in each time

**Layer 1 — Menus and pages stop disagreeing.**
Every place that offers a destination (sidebar groups and sub-links, More drawer, quick find, command palette, notification links, activity feed, dashboards) asks one resolver. If a page would refuse, the link is not printed. This alone removes the Expenses dead end and any other like it. No access is widened or narrowed.

**Layer 2 — Copy today's access into the grid, then let the grid rule.**
Seed a grant for every role that can open each page today, so the grid mirrors reality one-for-one. Then page gates and menus both read grants instead of the hard-coded lists, and the hard-coded lists are retired. A before/after access snapshot proves the set of who-can-open-what is unchanged. After this, opening a page to a role is a switch you flip, not a code change.

**Layer 3 — The three new switches you asked for.**
Added to the grid, per role and per person, and honoured by the existing screens:
- *Share links*: create, set PIN/expiry, and withdraw — for plan, phase, journey, report and shop price-list links.
- *Download files*: own files, others' files, and force watermark — the existing file policy becomes the grid's backing store rather than a separate idea.
- *Tools*: which tool categories a role may open — the existing tools screen keeps working, reading from the grid.

**Layer 4 — Custom roles become real.**
You create "Lab QA Lead", save its permissions, and assign a person to it. The person keeps a base role for compatibility, and the app resolves their permissions from the custom role when one is set — in the browser and in the database identically. Existing people are untouched.

**Layer 5 — Adding a person or an organisation stops being confusing.**
Today one dropdown mixes two different questions. The flow is split explicitly:
- *What they do* — their role (doctor, accounts, production…), which drives permissions.
- *Who they belong to* — the organisation, and the record they are linked to (this clinic, this lab, this vendor), which drives which projects they see.
Each step says in one line what the choice changes, and the screen shows the resulting access ("this person will see 12 projects, and can do X") before you save.

**Layer 6 — Full rendering walk.**
Every role, at desktop and phone width, signed in: every page, every menu, every sub-section, every dialog — checking nothing shows a dead link, nothing renders an empty screen where a refusal or a real list belongs, and no console errors. Result written up role by role so we can call it done.

## What this changes for you, in plain terms

- Fewer dead ends: if a person can see a link, the page will open.
- You gain real control: opening or closing a whole section for a role becomes a switch, including sharing, downloads and tools.
- Risk, stated honestly: once the grid rules, a section stays hidden until it is granted. Layer 2's copy-across is what stops that biting — and the before/after snapshot is the proof.
- Money and clinical history are untouched throughout. Existing invoices, receipts and locked records keep their current rules.

## Technical notes

- Resolver: extend `src/lib/route-access.ts` into a single `canOpenRoute`-style resolver backed by grants; `Sidebar.tsx` sub-links, `MoreDrawer`, `CommandPalette`, notification/activity link builders all route through it. `scripts/lint-route-access.mjs` is repointed at the grid so drift keeps failing the build.
- Layer 2 seeds `permissions` + `role_permissions` from the current `allowedRoles` sets, then `ProtectedRoute` uses `requirePermission` (module.action) everywhere; `moduleAccess` read/domain levels map onto view vs edit grants. `access_parity_take` snapshots run before and after.
- Layer 3 adds permission rows `sharing.manage`, `sharing.view`, `assets.download` (+`download_others`, `watermark` resources) and `tools.use.<category>`; `has_permission` stays the single SQL authority, with `get_asset_access_policy` and `can_use_tool` reading grants.
- Layer 4 adds a nullable custom-role key on the user's role row; `usePermissions` and `has_permission` resolve grants from it when present, else the base role. Additive, no column drops.
- One access change per turn, live-SQL verification, browser walk each layer, typecheck + tests + build each turn.
