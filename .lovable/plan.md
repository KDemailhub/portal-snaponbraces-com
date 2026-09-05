# Organisation safety, discoverability, and test-ledger cleanup

## Confirmed current state

- The stuck create state comes from the shared submit guard: its mounted flag starts `true`, is set `false` by effect cleanup, and is never restored by effect setup. Under the development remount check, the request can succeed while the guard's `finally` skips clearing `busy`.
- There are five organisations including the default platform organisation. The four non-default organisations are:
  - **Pan Dental Surgery** — 1 member, 1 entity, 2 Circles, 12 projects and 13 active invoices. Not removable.
  - **ZZ TEST — Northgate Dental (TEST)** — 9 members, 2 entities, 3 Circles, 1 invite, 1 knowledge document, 1 tool, 8 projects, 2 active invoices and 1 receipt. Keep unless the whole test world is deliberately retired later.
  - **ZZ TEST — Apex Dental Lab (TEST)** — 5 members, 1 entity, 1 Circle, 2 invites, 8 projects, 2 active invoices and 1 receipt. Keep unless the whole test world is deliberately retired later.
  - **dasfcasdfcasdf** — no people, entities, Circles, invites, rate cards, terms, projects, clinical records or financial records; only automatically seeded module rows. This is the sole safely removable junk organisation.
- The remaining test money set is one linked trio: paid invoice **TEST-INV-PAID** (8,000), issued credit note **CN-2026-0003** (-500), and receipt **TEST-RCPT-001** (8,000). It has no contribution claims/postings, credit applications, credit lots or shadow claims. Four historical domain events reference it; those remain as immutable history. Issued credit notes are protected from ordinary updates, so cleanup needs one explicit audited maintenance operation rather than three independent UI writes.

## 1. Fix the stuck create dialog first

- Correct the shared submit guard lifecycle so each effect setup marks the component mounted and every settled request releases `busy` in `finally`.
- Keep duplicate-submit protection intact while a request is active.
- In the organisation dialog:
  - close and reset only after a successful response;
  - refresh the organisation list after success;
  - show the returned error and remain open on failure;
  - always restore the enabled submit state after success, failure, or thrown error.
- Add focused regression coverage for success, returned database error, and thrown request failure. Reproduce the original flow in the live preview and confirm one click creates exactly one organisation.

## 2. Add guarded organisation retirement

Build a platform-admin-only impact preview and action. The preview will name:

- people losing organisation membership;
- entities owned by the organisation;
- Circles and their memberships/resources;
- rate cards and settlement terms;
- invites, modules, tools and knowledge records;
- projects linked through its entities;
- clinical and financial records tied to those projects or the organisation.

Rules:

- **Hard delete** is offered only when the organisation has no real clinical/financial history and no meaningful dependants beyond generated module rows.
- If real history exists, hard delete is refused and the dialog explains exactly why.
- **Archive** is the non-destructive alternative: add an explicit archived state, hide archived organisations from normal working lists, block new membership/record creation under them, and preserve historical links and reports.
- Default/platform organisation deletion is always refused.
- Database preview and commit re-check the same predicates in one protected function so the state cannot change between the warning and action.
- Record an audit row with actor, organisation, action and impact counts.

After verification, hard-delete only **dasfcasdfcasdf** and reconcile that no rows still reference its id. Do not remove or archive the other organisations.

## 3. Add the two discoverability links only

- On every organisation row in Workspace Setup, add **Add person**, linking to `/organisations/{id}?tab=people&add=1`.
- Add the same affordance to the organisation page header.
- Make `add=1` open the existing Add-a-person dialog once, then remove/consume the flag so closing it does not reopen it.
- Do not add a Settings/Team entry point and do not create another screen.

## 4. Retire the linked test money trio atomically

- Add/use one platform-admin maintenance operation that soft-deletes the receipt, issued credit note and paid invoice together in one transaction.
- Use the existing explicit invoice override only inside that protected operation; ordinary issued-credit-note immutability remains unchanged.
- Re-run contribution/shadow reconciliation in the same transaction and write one audit record naming all three ids.
- Preserve the four historical domain events rather than deleting history.
- Abort the entire transaction if any newly discovered dependent money row exists.

## Verification and stopping rules

- Take access parity snapshots before and after. Expected result: byte-identical; any access-cell change stops the turn.
- Verify create success and failure from the live interface, including dialog state and list refresh.
- Verify organisation preview/refusal as platform admin: empty junk organisation deletable; Pan Dental and both ZZ TEST organisations refused for hard deletion.
- After deleting the junk organisation, confirm zero remaining references to it.
- After retiring the test trio, confirm genuine zero active rows for the three document references and amounts, zero dangling money dependencies, and reconciled contribution/credit/shadow totals.
- Run focused tests, type checks, route/link guards, schema-drift guard and the production build; report any pre-existing warnings separately.
