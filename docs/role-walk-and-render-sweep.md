# Render sweep + per-role walk against the permission grid

Date: 2026-09-17. Nothing in this pass changed who can see or do anything.

## 1. Render sweep (signed in as platform admin)

All 70 non-parameter pages under `src/routes/_shell` were opened in a real
browser at 1280px. Result: **70/70 rendered**, no crash screens, no console or
page errors, no redirect to sign-in. Eighteen pages needed more than ~1.2s to
paint their first content (admin catalogue, exports, data quality, knowledge
base, tools, visual guides, analytics, appointments, assets, expenses, new
invoice, case submission, rate cards, messages, AI usage, assignments, critical
transitions, home); they render correctly with a normal wait and are simply
data-heavy.

## 2. Per-role walk against the grid

`ProtectedRoute` decides page access from the saved grid
(`route.open.<page>` switches) for every path the grid describes, and only
falls back to the mirrored role lists for pages the grid does not describe.
The walk compared, for all 12 non-admin roles, the grid rows in the database
against the role lists in `src/lib/route-access.ts`:

| role | pages in code | pages in grid | wrongly hidden | wrongly offered |
|---|---|---|---|---|
| accounts | 28 | 28 | 0 | 0 |
| clinic | 17 | 17 | 0 | 0 |
| coordinator | 36 | 36 | 0 | 0 |
| customer_agent | 21 | 21 | 0 | 0 |
| designer | 10 | 10 | 0 | 0 |
| dispatch | 10 | 10 | 0 | 0 |
| doctor | 23 | 23 | 0 | 0 |
| lab | 17 | 17 | 0 | 0 |
| production | 13 | 13 | 0 | 0 |
| receptionist | 22 | 22 | 0 | 0 |
| sales | 21 | 21 | 0 | 0 |
| user | 16 | 16 | 0 | 0 |

234 switches, zero divergence. Menus, quick-find, notification links and the
page guards all read this same resolver, so a link is only offered where the
page will actually open.

## 3. The three newer controls

| control | granted to |
|---|---|
| Create and manage share links (`sharing.manage`) | accounts, coordinator, doctor, receptionist |
| Download files (`assets.download`) | coordinator, customer_agent, designer, doctor, production |
| Tools access (`tools.view`) | every non-admin role |
| Add/edit tools (`tools.create` / `tools.edit`) | nobody — administrator only, by design |

Everyone who can see Files (`assets.view`) but cannot download — clinic, lab,
sales, plain user — sees the file and is refused the download, which is the
intended split.

## 4. Not provable in this workspace

- Signed-in walks as each of the 12 roles: this workspace has one login (the
  root administrator) and no other people yet, so a real per-role sign-in walk
  has to be repeated after the people are registered. The grid comparison above
  is the strongest proof available until then.
- Direct-message email delivery: no sender domain is verified here yet.

## 5. Live search coverage

Every dropdown fed by live or long data now has a search box: countries and
timezones (sign-up and team profile), currencies (invoice and estimate), labs,
companies, clinics, doctors, projects, people, entities, presets, consent
templates, inventory items, tools categories and storefront categories.
`node scripts/lint-searchable-select.mjs` reports 0 unconverted controls. The 68
remaining `.map()`-backed dropdowns are short fixed lists (statuses, payment
methods, priorities, arch options, blood groups and similar) where a search box
would only add noise.
