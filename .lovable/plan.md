# Close-out: organisation hierarchy, wiring fixes, then navigation reference material

Two parts. Part A finishes the genuinely-pending work and fixes what I verified is
mis-wired. Part B produces `docs/navigation-map.md` as raw reference material for the
manual you are writing separately.

## What I checked first (live code + live data)

- There is exactly **one** organisation: `Snapon Braces`, kind `platform`, `is_default = true`.
  There is **no way to create an organisation anywhere in the app** — no screen writes to
  `organisations` at all. New tenants can only appear by direct database insert.
- `/organisations` and `/organisations/:id` are **not in the sidebar**. The only way in is
  typing the URL or the old `/admin/assignments` bookmark, which redirects there.
- `entity_users` holds 11 rows and **every one of them has role `owner`**. The membership
  backfill was meant to write `member`. As it stands, org role carries no hierarchy:
  everybody is an owner of the platform org.
- Rate cards: the screen (`Rate Cards`, `/finance/rate-cards`) is live with working
  `Save rate card` / `Save terms` dialogs, but `fee_schedules` and `fee_schedule_lines`
  are both **empty** — nothing has ever been created through it, so no invoice has ever
  priced a contribution from a rate card.
- Email delivery, latest state per message: 25 `sent`, 26 `suppressed`, 14 `dlq`, 2 `bounced`.
  The 14 DLQ items are unexplained and need a cause before we call email done.
- 37 shell routes have no navigation entry, and 7 page components under `src/pages/`
  are not referenced by any route file.

## Part A — fixes, in this order

### A1. Organisation creation and the org-admin hierarchy
- Add organisation creation for platform admin: a `New organisation` action on
  `/organisations` that captures name, kind (clinic / lab / clinic+lab / platform) and
  writes the conservative default module set already implemented for new orgs.
- Nominate an **organisation admin** at creation: the first membership is written as
  `owner`; every later person provisioned into that org defaults to `member`.
- Correct the existing data: keep the true platform admin as `owner`, demote the other
  10 backfilled memberships to `member`, logged and reversible.
- Enforce the authority rule already agreed: an org `owner` may invite `member` /
  `viewer` into their own org only; elevated global roles still require platform-admin
  approval. Enforced in the database, not just in the dialog.

### A2. Make the organisation surface reachable
- Add `Organisations` to the sidebar Admin → Workspace group (platform admin only), so
  the People / Access / Finance / Modules / Activity tabs stop being URL-only.
- Give the org owner a scoped view of their own organisation only.

### A3. Rate cards end-to-end proof
- Create one real rate card with a line and one settlement terms row for an existing
  party through the screen, run an invoice through the contribution ledger, and show the
  posting it produces. If the path breaks anywhere, fix it there.
- Confirm `org_claim_types` still governs which claim types the org offers, inside the
  enabled Finance module (unchanged mechanism).

### A4. Email: account for the 14 DLQ messages
- Classify them by template and failure reason, state plainly which were genuine
  failures versus artefacts of the earlier reprovisioning, and confirm the four queue
  functions still hold their `search_path`.
- No resends of historical rows.

### A5. Sweep
- Fix the `Error: aborted` runtime error currently reported by the preview.
- Reconnect or explicitly retire the unreferenced page components and the nav-less
  routes found above — each one is either wired in, linked from where it belongs, or
  deleted. Nothing stays in a half state.

## Part B — `docs/navigation-map.md`

Reference material only, no prose narrative. Grouped by module in **sidebar order**:
Home / Projects / Schedule / Clinical / Operations / Finance (incl. the Billing block) /
People / Admin (Workspace, Catalogue & Templates, Knowledge, Monitoring, Data), then
public token screens.

For every reachable screen, one entry with:
- route path, and the sidebar/nav label exactly as it appears in code
- global roles that can reach it, and org roles that can reach it
- primary actions, each with its exact button label
- the precondition for each action ("needs an open draft invoice", "needs a completed
  procedure", "needs a published plan with a selected option", etc.)
- where the user lands afterwards

Then two closing sections:
- **Screens that exist but are not reachable from navigation** — path, what renders
  there, and how it is currently reached if at all
- **Nav items that lead somewhere broken** — label, target, and the failure

Labels and paths come from the code, not from memory, and every precondition is checked
against the actual guard in the handler.

## Technical notes

- Org creation and membership authority land as one migration (table writes plus a
  `SECURITY DEFINER` function honouring the caps rule); the demotion of the 10 rows is a
  separate logged, reversible statement.
- Navigation gating stays on the single existing resolver (`useOrgModules` +
  `permModuleForNav`); no second visibility config is introduced.
- Parity snapshots taken before and after each database change; project and permission
  cell counts expected unchanged except the deliberate org-role demotions.
