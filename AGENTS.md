# Project rules

- All new monetary records resolve and freeze FX at save time; authorised manual rates win, otherwise live then workspace fallback, because historical USD roll-ups must never drift.

- Read src/lib/AGENTS.md before library edits.
- Case-request reads use typed entity IDs, never names, so names cannot grant access.
- Patient lab work uses pre-approved vendor_orders; materials, consumables, equipment and other clinic purchases use approval-gated purchase_requests, keeping care immediate and spending under HoD oversight.
- Approved plans are locked by database triggers (locked_at); changes only via create_plan_refinement revisions, so approved clinical content never changes in place.
- Plan authoring (create/edit treatment_plans and plan_sections) is gated in the database by can_author_plans (admin or design.edit); status moves by can_progress_plans; the plan screen mirrors it — so customers can view but never write plans.
- Case requests and shop orders use one server-side recipient resolver for creator acknowledgement plus organisation-owner and app-admin alerts, so UI paths cannot omit required recipients.
- The case request form shows clients only their own practice and doctors; lab, company and assignments are admin-only but still auto-filled and saved, so access and billing wiring never depend on what clients pick.
- Autosave updates draft rows only, so late saves cannot revert submitted requests.

- Access = role grant AND org module switch (route_module SQL / routeModule client); aligner tracking uses its permission, not role lists. Clinical notes list shares the detail permission and requires clinical view, avoiding an unguarded chooser.
- Internal staff roles may never be held by members of client (clinic/lab) organisations — enforced by a DB trigger, because client users must not reach internal records.

- Role edits add/remove one role, never overwrite the set; setup templates are the default, preserving multi-role users.
- Admin server actions query the caller's admin role explicitly and fail closed on errors; querying one of all roles rejects multi-role admins.
- Client permission checks distinguish explicit user overrides from role grants and follow live has_permission precedence: resource override, module override, then role union; otherwise offered actions disagree with enforced access.

- The global Shop catalogue and item-request review are gated by SQL can_manage_catalogue (admin, or storefront.manage held by a non-client member), because role lists let client front-desk staff edit the shared catalogue.
- Pending shop-request photos live in the private shop-request-images bucket as paths and are read through signed links; only photos chosen at approval are copied to the public catalogue, so unapproved uploads never become public.
- Non-admin transactional email may only target addresses the caller can read via RLS (profiles, entity contacts, patient contacts); administrators may email anyone, so the app cannot be used as an open mail relay.
- Effective access shown in setup screens comes from SQL effective_module_access (has_permission + org switch), never from browser re-derivation, so the display cannot disagree with enforcement.
- SQL: docs/db-direct/.
- Stock lives in stockrooms: inventory_items.org_id NULL = central lab, otherwise the clinic organisation; clinic rows link to a central item via master_item_id, and access goes through SQL can_use_inventory — so lab jobs consume only lab stock and clinic procedures consume only the patient's clinic stock.
- Migrations 0001–0007 are no-op stubs (originals in docs/db-direct/replayed-migrations/) because they were already live and replaying them would overwrite newer policies; new schema changes go through the migration tool again.
- SQL receive_shop_order requires shopper/admin, approval and stockroom create access; one receipt per order prevents double credit.
- Shop and case conversion freeze the explicit legal issuer/prefix (shop-seller.server.ts, lab-seller.ts); missing seller blocks orders and billable conversion, never inferring buyer.
- Doctor stock reports follow procedure performers through RLS, not project doctors or completion users, to avoid false attribution.
- Patient prices: org_procedure_prices overrides presets.unit_price per organisation (project's clinic org); all price pickers go through src/lib/org-prices.ts; commissions stay shares of billed amounts, never a second price list — so one price has one home.
- Bill numbers use server-assigned issuing-org prefix series (next_document_number); issuer is frozen to prevent cross-tenant collisions.
- Test-record review is server-admin-verified, read-only and caller-RLS-scoped; markers nominate candidates, never deletion authority or full readiness.
- Shop prices per organisation live in org_product_prices (variant > product > catalogue) resolved by src/lib/shop-org-prices.ts on both server and Shop screen; only catalogue managers write them, and shoppers in several organisations pay catalogue prices unless the order names one they belong to.
- Admin-only copy_org_prices/seed_org_stock add missing rows only; reruns preserve prices/stock.
- Create orgs via create_organisation_guided: explicit row per module (missing row = enabled).
